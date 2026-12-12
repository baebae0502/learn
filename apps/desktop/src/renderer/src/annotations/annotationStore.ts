import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import {
  ANNOTATION_LIMITS, ERROR_CODES, readingPlace, type AnnotationOp, type AnnotationRecord, type AnnotationsApplied, type AnnotationsApplyInput,
  type AnnotationsChanged, type AnnotationsList, type CardRecord, type ErrorCode, type ImageInput, type LearnApi,
} from '@learn/domain';
import { unwrap } from '../api';
import { keys } from '../data/queries';
import { queryClient } from '../data/query-client';
import { changesDuplicateNotes } from '../organize/duplicateNotes';
import { cachedSnapshot } from '../organize/snapshotCache';
import { createSearchWords } from './searchWords';
import { readWindowParams } from '../ui/platform';
import type { LearnAnnotationsProbe } from '../viewers/pdf/annotationProbe';
import type { FrameProbe } from '../viewers/video/FrameDraw';
import { foldPending, mergePending, opId, toWireOps, type PendingOp } from './saveQueue';
import { EMPTY_STACKS, dropPictures, inverseOf, popRedo, popUndo, pushStep, type UndoStacks, type UndoStep } from './undo';

export interface SaveState {
  state: 'idle' | 'saving' | 'saved' | 'failed';
  /** When `state` last changed (ms, `nowMs`). */
  since: number;
  savedAt: string | null;
  code: ErrorCode | null;
  /** The annotations the unsent, the sent-but-unanswered and the set-aside changes touch. */
  unsaved: number;
  /** The annotations of the changes main refused for a reason that will not pass by itself (`failureKind` 'lasting'): kept for 임시 내보내기 and 다시 시도. */
  refused: number;
  /** Anything was changed in this window since the item was read: the chip shows "saved" only then. */
  touched: boolean;
}

export interface ItemAnnotations {
  itemId: string;
  loaded: boolean;
  records: Map<string, AnnotationRecord>;
  /** Deleted records, kept so an undo can bring them back. */
  stash: Map<string, AnnotationRecord>;
  /** The item's live check questions (spec 13.8), as the library lists them. */
  cards: CardRecord[];
  /** Deleted check questions, kept so an undo can bring them back. */
  cardStash: Map<string, CardRecord>;
  byPage: Map<number, string[]>;
  byTime: string[];
  pending: PendingOp[];
  inFlight: PendingOp[];
  stacks: UndoStacks;
  save: SaveState;
  failures: number;
}

export type AnnotationNotice = 'reloaded' | 'limit';

export interface AnnotationsDeps {
  list(itemId: string): Promise<AnnotationsList>;
  apply(input: AnnotationsApplyInput): Promise<AnnotationsApplied>;
  newId(): string;
  nowIso(): string;
  nowMs(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(t: unknown): void;
  notice(itemId: string, n: AnnotationNotice): void;
}

export interface ActOptions {
  when: 'now' | 'debounce';
  undo: boolean;
  /** Where undo and redo take the reader. Left out, it is read from the first changed annotation. */
  focus?: UndoStep['focus'];
  key?: string;
  /** For a step whose undo is not `inverseOf(forward)`: a long stroke's last update undoes as a delete. */
  inverse?: PendingOp[];
  /** For a step whose redo is not what was sent: a long stroke's last update, after its undo deleted it, is redone as a restore and the update. */
  forward?: PendingOp[];
}

export interface AnnotationsState {
  items: Record<string, ItemAnnotations>;
  load(itemId: string): Promise<void>;
  /** Reads a loaded item again (another save, a restore from the trash); held back while this window has unsaved changes. */
  reload(itemId: string): Promise<void>;
  drop(itemId: string): void;
  act(itemId: string, forward: PendingOp[], opts: ActOptions): void;
  undo(itemId: string): UndoStep['focus'] | null;
  redo(itemId: string): UndoStep['focus'] | null;
  flushItem(itemId: string, timeoutMs?: number): Promise<'saved' | 'unsaved'>;
  retry(itemId: string): void;
  unsavedOps(itemId: string): AnnotationOp[];
}

/** One call as it was first built: its id and its ops are never changed while it may be sent again (R-X9). */
interface Batch { operationId: string; wire: AnnotationOp[]; ops: PendingOp[] }

/** What the queue keeps for one item outside the state: timers, the call that is out, and who waits for it. */
interface Runtime {
  sending: boolean;
  /** The call being sent, or to be sent again. */
  batch: Batch | null;
  /**
   * The changes main refused for good, folded (foldPending), oldest first: nothing waits behind them; 임시 내보내기 writes them, 다시 시도 and 복원 put
   * them back at the head of `pending`. Main rolled each refused call back, so they need not go again as the same call (R-X9 is for a call that may
   * have been written).
   */
  aside: PendingOp[];
  /** The annotations whose changes 다시 시도 put back: a call that carries one and is refused for any reason but a passing one goes back aside. */
  resent: Set<string>;
  /**
   * The version each set-aside change of a stored mark was made against: a mark changed and saved since keeps its set-aside change aside on
   * 다시 시도, so an older change never writes over a newer one (it would have met VERSION_CONFLICT as the call it was).
   */
  asideAt: Map<string, number>;
  debounce: unknown;
  nowQueued: boolean;
  retryTimer: unknown;
  waiters: Array<(r: 'saved' | 'unsaved') => void>;
  reloadAfter: boolean;
  /** Counts the reads started and the local changes made: an answer is kept only if neither moved since it was asked for. */
  readGen: number;
  localGen: number;
  loading: Promise<void> | null;
}

const freshSave = (nowMs: number): SaveState => ({ state: 'idle', since: nowMs, savedAt: null, code: null, unsaved: 0, refused: 0, touched: false });

/**
 * What a refused call means for the queue: a version that moved elsewhere ('reload': what was not written is dropped and the item read again), the
 * item's limit ('limit': the same, with its notice), a request main will refuse however often it comes — a bad one, or an item that is gone or in the
 * trash ('lasting': the call is set aside), or anything else, which may pass ('transient': sent again).
 */
export function failureKind(code: ErrorCode): 'reload' | 'limit' | 'lasting' | 'transient' {
  if (code === 'VERSION_CONFLICT') return 'reload';
  if (code === 'LIMIT_REACHED') return 'limit';
  if (code === 'VALIDATION_FAILED' || code === 'NOT_FOUND') return 'lasting';
  return 'transient';
}
const idsOf = (ops: readonly PendingOp[]): Set<string> => new Set(ops.map(opId));
const errorCodeOf = (e: unknown): ErrorCode => {
  const code = e && typeof e === 'object' ? (e as { code?: unknown }).code : undefined;
  return typeof code === 'string' && (ERROR_CODES as readonly string[]).includes(code) ? (code as ErrorCode) : 'INTERNAL';
};

/**
 * Whether the item can take `adding` more annotations (ANNOTATION_LIMITS.perItem): main's own check, made before a create, so the limit is said
 * without main's refusal, whose reset drops the item's other unsent changes and its undo stack.
 */
export const hasRoom = (it: ItemAnnotations | undefined, adding = 1): boolean => (it?.records.size ?? 0) + adding <= ANNOTATION_LIMITS.perItem;

/** The page index of a PDF's note and the start of a time's, by the order each list is read in. */
function indexOf(records: ReadonlyMap<string, AnnotationRecord>): { byPage: Map<number, string[]>; byTime: string[] } {
  const byPage = new Map<number, string[]>();
  const timed: Array<{ id: string; atMs: number; createdAt: string }> = [];
  for (const r of records.values()) {
    const place = readingPlace(r.anchor, r.body);
    if (place.pageIndex !== null) {
      const list = byPage.get(place.pageIndex);
      if (list) list.push(r.id);
      else byPage.set(place.pageIndex, [r.id]);
    } else if (place.atMs !== null) timed.push({ id: r.id, atMs: place.atMs, createdAt: r.createdAt });
  }
  timed.sort((a, b) => a.atMs - b.atMs || (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0) || (a.id < b.id ? -1 : 1));
  return { byPage, byTime: timed.map((t) => t.id) };
}

export function createAnnotationsStore(deps: AnnotationsDeps): StoreApi<AnnotationsState> {
  const runtimes = new Map<string, Runtime>();
  const store = createStore<AnnotationsState>()((set, get) => {
    const item = (id: string): ItemAnnotations | undefined => get().items[id];
    const patch = (id: string, fn: (it: ItemAnnotations) => Partial<ItemAnnotations>): void => {
      set((s) => {
        const it = s.items[id];
        return it ? { items: { ...s.items, [id]: { ...it, ...fn(it) } } } : s;
      });
    };
    const setSave = (id: string, p: Partial<SaveState>): void =>
      patch(id, (it) => ({ save: { ...it.save, ...p, since: p.state !== undefined && p.state !== it.save.state ? deps.nowMs() : it.save.since } }));
    const asideOps = (rt: Runtime | undefined): PendingOp[] => rt?.aside ?? [];
    const unsavedOf = (pending: readonly PendingOp[], inFlight: readonly PendingOp[], rt: Runtime | undefined): number =>
      new Set([...pending, ...inFlight, ...asideOps(rt)].map(opId)).size;
    const refusedOf = (rt: Runtime | undefined): number => new Set(asideOps(rt).map(opId)).size;
    const ensure = (id: string): Runtime => {
      let rt = runtimes.get(id);
      if (!rt) {
        rt = { sending: false, batch: null, aside: [], resent: new Set(), asideAt: new Map(), debounce: null, nowQueued: false, retryTimer: null, waiters: [], reloadAfter: false, readGen: 0, localGen: 0, loading: null };
        runtimes.set(id, rt);
      }
      if (!get().items[id]) {
        const empty: ItemAnnotations = {
          itemId: id, loaded: false, records: new Map(), stash: new Map(), cards: [], cardStash: new Map(), byPage: new Map(), byTime: [], pending: [], inFlight: [], stacks: EMPTY_STACKS,
          save: freshSave(deps.nowMs()), failures: 0,
        };
        set((s) => ({ items: { ...s.items, [id]: empty } }));
      }
      return rt;
    };
    const clearTimers = (rt: Runtime): void => {
      if (rt.debounce !== null) deps.clearTimer(rt.debounce);
      if (rt.retryTimer !== null) deps.clearTimer(rt.retryTimer);
      rt.debounce = null;
      rt.retryTimer = null;
    };
    const settle = (rt: Runtime, r: 'saved' | 'unsaved'): void => {
      const ws = rt.waiters.splice(0);
      for (const w of ws) w(r);
    };
    const versionOf = (it: ItemAnnotations) => (id: string): number =>
      it.records.get(id)?.version ?? it.stash.get(id)?.version ?? it.cards.find((c) => c.id === id)?.version ?? it.cardStash.get(id)?.version ?? 0;
    const busy = (id: string): boolean => {
      const it = item(id);
      const rt = runtimes.get(id);
      return !!it && !!rt && (it.pending.length > 0 || it.inFlight.length > 0 || rt.sending || rt.batch !== null);
    };

    /** Reads the item and replaces memory with it; held back while unsaved changes would be wiped by it. */
    async function read(id: string): Promise<void> {
      const rt = ensure(id);
      if (busy(id)) { rt.reloadAfter = true; return; }
      const mine = ++rt.readGen;
      const local = rt.localGen;
      const list = await deps.list(id);
      if (runtimes.get(id) !== rt) return;
      // A later read will answer for this one.
      if (rt.readGen !== mine) return;
      // The answer is older than a change made here: it is read again once there is nothing unsaved, so it cannot overwrite newer memory.
      if (rt.localGen !== local || busy(id)) { rt.reloadAfter = true; readAgainIfAsked(id, rt); return; }
      const records = new Map(list.annotations.map((r) => [r.id, r] as const));
      const live = new Set(list.cards.map((c) => c.id));
      patch(id, (it) => {
        const stash = new Map([...it.stash].filter(([k]) => !records.has(k)));
        const cardStash = new Map([...it.cardStash].filter(([k]) => !live.has(k)));
        return { loaded: true, records, stash, cards: list.cards, cardStash, ...indexOf(records) };
      });
    }
    const readAgainIfAsked = (id: string, rt: Runtime): void => {
      if (!rt.reloadAfter || busy(id)) return;
      rt.reloadAfter = false;
      void read(id).catch(() => undefined);
    };

    /** Drops what was not written and reads the item again (a version that moved, or a limit that was met). */
    async function resetAfter(id: string, rt: Runtime, notice: AnnotationNotice): Promise<void> {
      clearTimers(rt);
      rt.batch = null;
      rt.sending = false;
      rt.reloadAfter = false;
      // What was set aside stays: it is not what this reset is about, and 임시 내보내기 still has it. So do the changes 다시 시도 put back that wait.
      const cur = item(id);
      if (cur) rt.aside = foldPending([...rt.aside, ...[...cur.inFlight, ...cur.pending].filter((o) => rt.resent.has(opId(o)))]);
      rt.resent.clear();
      patch(id, (it) => ({ pending: [], inFlight: [], stacks: EMPTY_STACKS, failures: 0, save: { ...it.save, state: 'idle', since: deps.nowMs(), code: null, unsaved: unsavedOf([], [], rt), refused: refusedOf(rt) } }));
      settle(rt, 'unsaved');
      try {
        await read(id);
      } catch {
        // The notice still says the unsaved changes were dropped; a failed read leaves what memory had.
      }
      if (runtimes.get(id) === rt) deps.notice(id, notice);
    }

    function pump(id: string, force: boolean): void {
      const it = item(id);
      const rt = runtimes.get(id);
      if (!it || !rt || rt.sending) return;
      if (force) {
        if (rt.retryTimer !== null) { deps.clearTimer(rt.retryTimer); rt.retryTimer = null; }
      } else if (rt.retryTimer !== null || it.save.state === 'failed') return;
      if (!rt.batch) {
        // An edit of a mark whose create main refused for good waits with it: sent alone it names version 0, which main can only refuse.
        let pending = it.pending;
        const unborn = new Set(rt.aside.flatMap((o) => (o.kind === 'create' ? [o.record.id] : [])));
        let emptied = false;
        if (unborn.size > 0 && pending.some((o) => unborn.has(opId(o)))) {
          rt.aside = foldPending([...rt.aside, ...pending.filter((o) => unborn.has(opId(o)))]);
          pending = pending.filter((o) => !unborn.has(opId(o)));
          emptied = pending.length === 0;
          const held = pending;
          patch(id, (cur) => ({ pending: held, save: { ...cur.save, unsaved: unsavedOf(held, cur.inFlight, rt), refused: refusedOf(rt) } }));
        }
        if (pending.length === 0) {
          if (emptied) {
            // R2-1: the refused create took the waiting edits aside with it and nothing is left to send; end as setAside's end does.
            const cur = item(id)!;
            setSave(id, { state: cur.save.unsaved === 0 && cur.save.refused === 0 ? 'saved' : 'idle' });
          }
          settle(rt, refusedOf(rt) === 0 ? 'saved' : 'unsaved');
          if (emptied) readAgainIfAsked(id, rt);
          return;
        }
        const ops = pending.slice(0, ANNOTATION_LIMITS.opsPerApply);
        rt.batch = { operationId: deps.newId(), wire: toWireOps(ops, versionOf(it)), ops };
        const rest = pending.slice(ops.length);
        patch(id, () => ({ inFlight: ops, pending: rest }));
      }
      void send(id, rt);
    }

    /**
     * Main refused the call for good (I2): its changes are set aside, folded with any already there, not sent again by themselves, so nothing after
     * them waits for them. They stay in the count and in 임시 내보내기, 다시 시도 and 복원 send them again, and the item is read again so memory
     * shows what the library holds.
     */
    function setAside(id: string, rt: Runtime, batch: Batch, code: ErrorCode): void {
      rt.batch = null;
      for (const o of batch.ops) rt.resent.delete(opId(o));
      for (const w of batch.wire) if (w.op !== 'create') rt.asideAt.set(w.id, w.expectedVersion);
      rt.aside = foldPending([...rt.aside, ...batch.ops]);
      rt.reloadAfter = true;
      patch(id, (it) => ({ inFlight: [], failures: 0, save: { ...it.save, code, unsaved: unsavedOf(it.pending, [], rt), refused: refusedOf(rt) } }));
      const it = item(id)!;
      if (it.pending.length > 0 && rt.debounce === null) {
        pump(id, false);
        return;
      }
      setSave(id, { state: 'idle' });
      // A flush waiting for this item has its answer: not everything is on disk.
      if (it.pending.length === 0) settle(rt, 'unsaved');
      readAgainIfAsked(id, rt);
    }

    async function send(id: string, rt: Runtime): Promise<void> {
      const batch = rt.batch!;
      rt.sending = true;
      setSave(id, { state: 'saving' });
      let applied: AnnotationsApplied;
      try {
        applied = await deps.apply({ itemId: id, operationId: batch.operationId, ops: batch.wire });
      } catch (e) {
        if (runtimes.get(id) !== rt) return;
        rt.sending = false;
        const code = errorCodeOf(e);
        const kind = failureKind(code);
        // Changes 다시 시도 put back that still cannot be written go back aside: they must not take the newer changes and the stacks with them.
        if (kind === 'lasting' || (kind !== 'transient' && batch.ops.some((o) => rt.resent.has(opId(o))))) {
          setAside(id, rt, batch, code);
          return;
        }
        if (kind === 'reload' || kind === 'limit') {
          await resetAfter(id, rt, kind === 'reload' ? 'reloaded' : 'limit');
          return;
        }
        const failures = (item(id)?.failures ?? 0) + 1;
        patch(id, () => ({ failures }));
        if (failures === 1) {
          rt.retryTimer = deps.setTimer(() => {
            rt.retryTimer = null;
            pump(id, false);
          }, ANNOTATION_LIMITS.retryMs);
        } else {
          setSave(id, { state: 'failed', code });
          settle(rt, 'unsaved');
        }
        return;
      }
      if (runtimes.get(id) !== rt) return;
      rt.sending = false;
      rt.batch = null;
      // Changes put back by 다시 시도 and stored now made rows memory no longer shows (it was read again when they were set aside).
      let resentStored = false;
      for (const o of batch.ops) {
        if (rt.resent.delete(opId(o))) {
          rt.asideAt.delete(opId(o));
          resentStored = true;
        }
      }
      if (resentStored) rt.reloadAfter = true;
      const versions = new Map(applied.versions.map((v) => [v.id, v.version] as const));
      const stored = new Set(batch.ops.flatMap((o) => (o.kind === 'create' && o.image !== undefined ? [o.record.id] : [])));
      patch(id, (it) => {
        const bump = <R extends { version: number }>(m: Map<string, R>): Map<string, R> => {
          let out = m;
          for (const [k, r] of m) {
            const v = versions.get(k);
            if (v !== undefined && v !== r.version) {
              if (out === m) out = new Map(m);
              out.set(k, { ...r, version: v });
            }
          }
          return out;
        };
        const cards = it.cards.some((c) => versions.has(c.id) && versions.get(c.id) !== c.version)
          ? it.cards.map((c) => (versions.has(c.id) ? { ...c, version: versions.get(c.id)! } : c))
          : it.cards;
        const inFlight: PendingOp[] = [];
        return {
          records: bump(it.records), stash: bump(it.stash), cards, cardStash: bump(it.cardStash), inFlight, failures: 0, stacks: dropPictures(it.stacks, stored),
          save: { ...it.save, unsaved: unsavedOf(it.pending, inFlight, rt), refused: refusedOf(rt) },
        };
      });
      const it = item(id)!;
      if (it.pending.length > 0 && rt.debounce === null) {
        setSave(id, { state: 'saving' });
        pump(id, false);
        return;
      }
      setSave(id, { state: 'saved', code: null, savedAt: deps.nowIso() });
      if (it.pending.length === 0) settle(rt, 'saved');
      readAgainIfAsked(id, rt);
    }

    /** Puts the sending off to the next microtask (`now`) or 500 ms after the last change (`debounce`). */
    function schedule(id: string, rt: Runtime, when: 'now' | 'debounce'): void {
      if (when === 'now') {
        if (rt.debounce !== null) { deps.clearTimer(rt.debounce); rt.debounce = null; }
        if (rt.nowQueued) return;
        rt.nowQueued = true;
        queueMicrotask(() => {
          rt.nowQueued = false;
          if (runtimes.get(id) === rt) pump(id, false);
        });
        return;
      }
      if (rt.nowQueued) return;
      if (rt.debounce !== null) deps.clearTimer(rt.debounce);
      rt.debounce = deps.setTimer(() => {
        rt.debounce = null;
        pump(id, false);
      }, ANNOTATION_LIMITS.saveDebounceMs);
    }

    /** Changes memory by `ops` and returns what must be written, and what undoes each. Does not queue anything. */
    function changeMemory(it: ItemAnnotations, rt: Runtime, ops: readonly PendingOp[]): {
      sent: PendingOp[]; inverse: PendingOp[]; records: Map<string, AnnotationRecord>; stash: Map<string, AnnotationRecord>; cards: CardRecord[]; cardStash: Map<string, CardRecord>; reindex: boolean;
    } {
      const records = new Map(it.records);
      const stash = new Map(it.stash);
      let cards = it.cards;
      let cardStash = it.cardStash;
      const sent: PendingOp[] = [];
      const inverse: PendingOp[] = [];
      let reindex = false;
      const known = (r: AnnotationRecord): boolean =>
        r.version > 0 || [...it.inFlight, ...(rt.batch?.ops ?? [])].some((o) => o.kind === 'create' && o.record.id === r.id);
      // A card's picture lives only in the create that made it: one that never reached the library is made again with it (main refuses a card without one).
      const pictureOf = (id: string): ImageInput | undefined => {
        for (const s of [...it.stacks.undo, ...it.stacks.redo]) {
          for (const o of [...s.forward, ...s.inverse]) if (o.kind === 'create' && o.record.id === id && o.image) return o.image;
        }
        return undefined;
      };
      const run = (op: PendingOp, picture?: ImageInput): void => {
        const id = opId(op);
        const before = records.get(id) ?? stash.get(id);
        switch (op.kind) {
          case 'create': {
            const back = stash.get(id);
            if (back) { run({ kind: 'restore', id }, op.image); return; }
            inverse.push(inverseOf(op, undefined));
            records.set(id, { ...op.record, version: 0 });
            sent.push(op);
            reindex = true;
            return;
          }
          case 'delete': {
            const r = records.get(id);
            if (!r) return;
            inverse.push(inverseOf(op, r));
            records.delete(id);
            stash.set(id, r);
            sent.push(op);
            reindex = true;
            return;
          }
          case 'restore': {
            const r = stash.get(id);
            if (!r) return;
            inverse.push(inverseOf(op, r));
            stash.delete(id);
            records.set(id, r);
            // A row that never reached the database comes back as a create, not as a restore of nothing.
            if (known(r)) sent.push(op);
            else {
              const image = picture ?? pictureOf(id);
              sent.push({ kind: 'create', record: r, ...(image ? { image } : {}) });
            }
            reindex = true;
            return;
          }
          case 'update': {
            const r = records.get(id);
            if (!r) return;
            inverse.push(inverseOf(op, before));
            records.set(id, { ...r, ...(op.color !== undefined ? { color: op.color } : {}), ...(op.body !== undefined ? { body: op.body } : {}), updatedAt: deps.nowIso() } as AnnotationRecord);
            sent.push(op);
            return;
          }
          // A check question is in the library from the start (a proposal accepted made it), so its delete and its undo are always sent.
          case 'deleteCard': {
            const c = cards.find((x) => x.id === id);
            if (!c) return;
            inverse.push(inverseOf(op, c));
            cards = cards.filter((x) => x.id !== id);
            cardStash = new Map(cardStash).set(id, c);
            sent.push(op);
            return;
          }
          case 'restoreCard': {
            const c = cardStash.get(id);
            if (!c) return;
            inverse.push(inverseOf(op, c));
            cardStash = new Map(cardStash);
            cardStash.delete(id);
            cards = [...cards, c];
            sent.push(op);
            return;
          }
        }
      };
      for (const op of ops) run(op);
      return { sent, inverse: inverse.reverse(), records, stash, cards, cardStash, reindex };
    }

    function apply(id: string, ops: readonly PendingOp[], when: 'now' | 'debounce'): { forward: PendingOp[]; inverse: PendingOp[] } | null {
      const rt = ensure(id);
      const it = item(id)!;
      const m = changeMemory(it, rt, ops);
      if (m.sent.length === 0) return null;
      let pending = it.pending;
      for (const op of m.sent) pending = mergePending(pending, op);
      patch(id, (cur) => ({
        records: m.records, stash: m.stash, cards: m.cards, cardStash: m.cardStash, ...(m.reindex ? indexOf(m.records) : {}), pending,
        save: { ...cur.save, touched: true, unsaved: unsavedOf(pending, cur.inFlight, rt) },
      }));
      rt.localGen += 1;
      schedule(id, rt, when);
      return { forward: m.sent, inverse: m.inverse };
    }

    const focusFor = (id: string, ops: readonly PendingOp[]): UndoStep['focus'] => {
      const it = item(id);
      const first = ops[0];
      const rid = first ? opId(first) : '';
      const r = first?.kind === 'create' ? first.record : it?.records.get(rid) ?? it?.stash.get(rid);
      const card = r === undefined ? (it?.cards.find((c) => c.id === rid) ?? it?.cardStash.get(rid)) : undefined;
      const place = r ? readingPlace(r.anchor, r.body) : card ? readingPlace(card.anchor) : null;
      return { id: rid, pageIndex: place?.pageIndex ?? null, atMs: place?.atMs ?? null };
    };

    /** Runs the next step of a stack; a step whose rows are gone changes nothing and is dropped, not moved to the other stack. */
    const step = (id: string, which: 'forward' | 'inverse', pop: (s: UndoStacks) => { stacks: UndoStacks; step: UndoStep } | null): UndoStep['focus'] | null => {
      let stacks = item(id)!.stacks;
      for (;;) {
        const popped = pop(stacks);
        if (!popped) { patch(id, () => ({ stacks })); return null; }
        if (apply(id, popped.step[which], 'now')) {
          patch(id, () => ({ stacks: popped.stacks }));
          return popped.step.focus;
        }
        stacks = which === 'inverse' ? { undo: popped.stacks.undo, redo: stacks.redo } : { undo: stacks.undo, redo: popped.stacks.redo };
      }
    };

    return {
      items: {},

      load(id) {
        const rt = ensure(id);
        if (item(id)!.loaded) return Promise.resolve();
        if (!rt.loading) {
          rt.loading = read(id).finally(() => { if (runtimes.get(id) === rt) rt.loading = null; });
        }
        return rt.loading;
      },

      reload(id) {
        if (!item(id)?.loaded) return Promise.resolve();
        return read(id).catch(() => undefined);
      },

      drop(id) {
        const rt = runtimes.get(id);
        if (rt) { clearTimers(rt); settle(rt, 'unsaved'); }
        runtimes.delete(id);
        set((s) => {
          if (!(id in s.items)) return s;
          const items = { ...s.items };
          delete items[id];
          return { items };
        });
      },

      act(id, forward, opts) {
        const first = opts.focus ?? focusFor(id, forward);
        const touched = [...new Set(forward.map(opId))];
        const focus = touched.length > 1 && first.ids === undefined ? { ...first, ids: touched } : first;
        ensure(id);
        // A step that would pass the item's limit is not made (each kind's own start checks first; this is the last guard).
        const it = item(id)!;
        const adds = forward.filter((op) => (op.kind === 'create' && !it.records.has(op.record.id)) || (op.kind === 'restore' && it.stash.has(op.id))).length;
        if (adds > 0 && !hasRoom(it, adds)) {
          deps.notice(id, 'limit');
          return;
        }
        const done = apply(id, forward, opts.when);
        if (!done || !opts.undo) return;
        const inverse = opts.inverse ?? done.inverse;
        const step: UndoStep = { forward: opts.forward ?? done.forward, inverse, focus, ...(opts.key !== undefined ? { key: opts.key } : {}) };
        patch(id, (it) => ({ stacks: pushStep(it.stacks, step) }));
      },

      undo(id) {
        const it = item(id);
        if (!it) return null;
        return step(id, 'inverse', popUndo);
      },

      redo(id) {
        const it = item(id);
        if (!it) return null;
        return step(id, 'forward', popRedo);
      },

      flushItem(id, timeoutMs = 3_000) {
        const it = item(id);
        const rt = runtimes.get(id);
        if (!it || !rt) return Promise.resolve('saved');
        if (it.pending.length === 0 && !rt.batch) return Promise.resolve('saved');
        return new Promise((resolve) => {
          let timer: unknown = null;
          const done = (r: 'saved' | 'unsaved'): void => {
            if (timer !== null) deps.clearTimer(timer);
            resolve(r);
          };
          rt.waiters.push(done);
          timer = deps.setTimer(() => {
            const at = rt.waiters.indexOf(done);
            if (at >= 0) rt.waiters.splice(at, 1);
            done('unsaved');
          }, timeoutMs);
          if (rt.debounce !== null) { deps.clearTimer(rt.debounce); rt.debounce = null; }
          pump(id, true);
        });
      },

      retry(id) {
        const rt = runtimes.get(id);
        const it = item(id);
        // What main refused for good goes back at the head of the queue, folded with what waits, and is sent in new calls with the versions memory
        // has now (re-review N2): an edit of a mark made in a refused call is then part of its create, not an update of version 0.
        if (rt && it && rt.aside.length > 0) {
          const version = versionOf(it);
          // A newer change of the mark that is in the air or waits for its 2 s retry also means the refused one is older (R2-2).
          const sent = new Set([...(rt.batch?.ops ?? []), ...it.inFlight].map(opId));
          const moved = (o: PendingOp): boolean => o.kind !== 'create' && rt.asideAt.has(opId(o)) && (sent.has(opId(o)) || rt.asideAt.get(opId(o)) !== version(opId(o)));
          const back = rt.aside.filter((o) => !moved(o));
          rt.aside = rt.aside.filter(moved);
          if (back.length > 0) {
            for (const o of back) rt.resent.add(opId(o));
            rt.reloadAfter = true;
            const pending = foldPending([...back, ...it.pending]);
            patch(id, (cur) => ({ pending, save: { ...cur.save, refused: refusedOf(rt), unsaved: unsavedOf(pending, cur.inFlight, rt) } }));
          }
        }
        pump(id, true);
      },

      unsavedOps(id) {
        const it = item(id);
        const rt = runtimes.get(id);
        if (!it) return [];
        // Each change as it stands now (re-review N1): a mark main never stored is one create with its latest content, never an update of version 0.
        return toWireOps(foldPending([...(rt?.aside ?? []), ...(rt?.batch?.ops ?? []), ...it.pending]), versionOf(it));
      },
    };
  });
  return store;
}

/**
 * Tells the store what main and the library say: another save of an item read here, an item gone for good, an item back from the trash (P-5).
 * An item back from the trash sends once more what main refused while it was there (I2): those changes can be written now.
 */
export function bindAnnotationEvents(store: StoreApi<AnnotationsState>, on: LearnApi['on']): () => void {
  const offChanged = on('annotations:changed', (p) => void store.getState().reload(p.itemId));
  const offLibrary = on('libraryChanged', (p) => {
    if (p.reason === 'purge') for (const id of p.itemIds ?? []) store.getState().drop(id);
    else if (p.reason === 'restore') {
      for (const id of p.itemIds ?? Object.keys(store.getState().items)) {
        void store.getState().reload(id);
        if ((store.getState().items[id]?.save.refused ?? 0) > 0) store.getState().retry(id);
      }
    }
  });
  return () => {
    offChanged();
    offLibrary();
  };
}

let noticeHandler: (itemId: string, n: AnnotationNotice) => void = () => undefined;
/** Task 15 sets the toast; until then a notice is dropped. */
export function setAnnotationNoticeHandler(fn: (itemId: string, n: AnnotationNotice) => void): void {
  noticeHandler = fn;
}

/** This window's store: `window.learn` is read at each call, so it may be made before the preload's api is there. */
export const annotationsStore: StoreApi<AnnotationsState> = createAnnotationsStore({
  list: (itemId) => unwrap(window.learn.annotations.list({ itemId })),
  apply: async (input) => {
    const applied = await unwrap(window.learn.annotations.apply(input));
    searchWords.saved(input.ops, (id) => {
      const it = annotationsStore.getState().items[input.itemId];
      return it?.records.get(id) ?? it?.stash.get(id);
    });
    // 중복 항목's 남김 and 필기 있음 follow which copies hold notes, and main pushes nothing to the window that saved (duplicateNotes.ts).
    if (changesDuplicateNotes(cachedSnapshot(), input.itemId, input.ops)) void queryClient.invalidateQueries({ queryKey: keys.organize });
    threadsAfterSave(annotationsStore.getState().items[input.itemId], input.ops);
    return applied;
  },
  newId: () => crypto.randomUUID(),
  nowIso: () => new Date().toISOString(),
  nowMs: () => Date.now(),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
  notice: (itemId, n) => noticeHandler(itemId, n),
});

/** The body search's answers follow a note's words (searchWords.ts): main pushes nothing to the window that saved, and the cache is never stale by itself. */
const searchWords = createSearchWords({
  invalidate: () => void queryClient.invalidateQueries({ queryKey: ['search'] }),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
  ms: 300,
});

/**
 * Whether a saved call deleted or brought back a note (a time memo too) or a check question that a tutor proposal made (`originMessageId`): its
 * card's line under the answer says so (spec 13.5 — "저장한 노트를 지웠습니다" ↔ "노트로 저장했습니다"). Looked up live or in the stash, where the
 * store already moved a deleted one before the call went. An edit of such a note changes no line.
 */
export function touchesSavedProposals(item: Pick<ItemAnnotations, 'records' | 'stash' | 'cards' | 'cardStash'> | undefined, ops: readonly AnnotationOp[]): boolean {
  if (item === undefined) return false;
  return ops.some((op) => {
    if (op.op === 'delete' || op.op === 'restore') return (item.records.get(op.id) ?? item.stash.get(op.id))?.originMessageId != null;
    if (op.op === 'deleteCard' || op.op === 'restoreCard') return (item.cards.find((c) => c.id === op.id) ?? item.cardStash.get(op.id))?.originMessageId != null;
    return false;
  });
}

/**
 * After a call main committed: the session threads are read again when it touched what a proposal saved (touchesSavedProposals). Main pushes
 * nothing to the window that saved, and a thread does not say which item a proposal's result is in, so every thread read here is (few are).
 */
export function threadsAfterSave(item: Pick<ItemAnnotations, 'records' | 'stash' | 'cards' | 'cardStash'> | undefined, ops: readonly AnnotationOp[]): void {
  if (touchesSavedProposals(item, ops)) void queryClient.invalidateQueries({ queryKey: ['sessions', 'get'] });
}

/**
 * A note or a check question saved from a tutor proposal is main's own write: a copy in a duplicate group may hold notes now, which the organize
 * snapshot says (OrganizeSnapshot.duplicateNotes), so it is read again. The store's own saves read it where they save (changesDuplicateNotes).
 */
export function organizeAfter(p: AnnotationsChanged): void {
  if (p.reason === 'accepted') void queryClient.invalidateQueries({ queryKey: keys.organize });
}

/** Starts listening to main's events for this window; the caller keeps the stop function (the app's start). */
export function startAnnotationEvents(): () => void {
  const stop = bindAnnotationEvents(annotationsStore, window.learn.on);
  const offWords = window.learn.on('annotations:changed', searchWords.changedElsewhere);
  const offOrganize = window.learn.on('annotations:changed', organizeAfter);
  return () => {
    stop();
    offWords();
    offOrganize();
  };
}

export function useItemAnnotations<T>(itemId: string, select: (s: ItemAnnotations | undefined) => T): T {
  return useStore(annotationsStore, (s) => select(s.items[itemId]));
}

declare global {
  interface Window {
    /** E2E only (the page's address carries e2e=1 in an unpackaged test run): this window's annotation store. */
    __learnAnnotations?: StoreApi<AnnotationsState> & Partial<LearnAnnotationsProbe> & Partial<FrameProbe>;
  }
}
if (typeof window !== 'undefined' && readWindowParams(window.location.search).e2e) window.__learnAnnotations = annotationsStore;
