import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { TUTOR_LIMITS, type PassageInput } from '@learn/domain';
import type { AttachableSelection } from '../viewers/pdf/selectionAnchor';
import { useReaderScope } from '../viewers/readerScope';
import type { CapturedFrame } from '../viewers/video/captureFrame';
import { useTutorTab } from './tutorStore';

/** A conversation id, or `new:${tabId}` for a session that is not made yet (spec 3.2 L4). */
export type BasketKey = string;

interface PassageBase {
  id: string;
  itemId: string;
  /** The passage's own one-line question (spec 3.1), or none. */
  question: string | null;
}
export type BasketPassage =
  | (PassageBase & { kind: 'text'; sel: AttachableSelection })
  | (PassageBase & { kind: 'cues'; trackId: string; fromCue: number; toCue: number; startMs: number; endMs: number; quote: string })
  | (PassageBase & { kind: 'frame'; frame: CapturedFrame });
// Task 15 adds | (PassageBase & { kind: 'region'; region: CapturedRegion }) with its rule ③ (picture, characters) and its PassageInput.

export type AddResult = 'added' | 'replaced' | 'same' | 'full' | 'images' | 'chars';
/** Why a passage did not fit: the three limits of one question (spec 3.1). */
export type BasketRefusal = Extract<AddResult, 'full' | 'images' | 'chars'>;

/** The blob: address a passage's thumbnail has, which the store owns until the passage is taken. */
const urlOf = (p: BasketPassage): string | null => (p.kind === 'frame' ? p.frame.url : null);
const isPicture = (p: BasketPassage): boolean => p.kind === 'frame';
/** The characters a passage adds to the question's text budget (spec 3.1: the sum of the passages' own words). */
const charsOf = (p: BasketPassage): number => (p.kind === 'text' ? p.sel.text.length : p.kind === 'cues' ? p.quote.length : 0);

function revoke(...passages: readonly BasketPassage[]): void {
  for (const p of passages) {
    const url = urlOf(p);
    if (url !== null) URL.revokeObjectURL(url);
  }
}

type Span = { start: number; end: number };
const spanOf = (p: BasketPassage & { kind: 'text' }): Span | null => p.sel.anchor.text.position ?? null;
const overlaps = (a: Span, b: Span): boolean => a.start < b.end && b.start < a.end;

/** The same place twice: a span of the same revision, page and offsets; a run of the same track and cues. */
function sameAs(a: BasketPassage, b: BasketPassage): boolean {
  if (a.kind === 'text' && b.kind === 'text') {
    const [x, y] = [spanOf(a), spanOf(b)];
    return a.itemId === b.itemId && a.sel.anchor.revisionId === b.sel.anchor.revisionId && a.sel.pageIndex === b.sel.pageIndex && (x !== null && y !== null ? x.start === y.start && x.end === y.end : a.sel.text === b.sel.text);
  }
  if (a.kind === 'cues' && b.kind === 'cues') return a.itemId === b.itemId && a.trackId === b.trackId && a.fromCue === b.fromCue && a.toCue === b.toCue;
  return false;
}

/** The last passage and the new one are of one kind, revision and page (a track) and their ranges overlap: a selection being dragged. */
function growsLast(last: BasketPassage, p: BasketPassage): boolean {
  if (last.kind === 'text' && p.kind === 'text') {
    const [x, y] = [spanOf(last), spanOf(p)];
    return last.itemId === p.itemId && last.sel.anchor.revisionId === p.sel.anchor.revisionId && last.sel.pageIndex === p.sel.pageIndex && x !== null && y !== null && overlaps(x, y);
  }
  if (last.kind === 'cues' && p.kind === 'cues') return last.itemId === p.itemId && last.trackId === p.trackId && last.fromCue <= p.toCue && p.fromCue <= last.toCue;
  return false;
}

/** The longest front part of `list` within the limits of one question, and what stopped the rest (null when all fit). */
function fit(list: readonly BasketPassage[]): { kept: BasketPassage[]; dropped: BasketPassage[]; why: BasketRefusal | null } {
  let pictures = 0;
  let chars = 0;
  for (const [n, p] of list.entries()) {
    pictures += isPicture(p) ? 1 : 0;
    chars += charsOf(p);
    const why: BasketRefusal | null = n >= TUTOR_LIMITS.passagesPerQuestion ? 'full' : pictures > TUTOR_LIMITS.imagesPerQuestion ? 'images' : chars > TUTOR_LIMITS.passagesChars ? 'chars' : null;
    if (why !== null) return { kept: list.slice(0, n), dropped: list.slice(n), why };
  }
  return { kept: [...list], dropped: [], why: null };
}

/**
 * Spec 3.2 L5: the same passage does nothing; one overlapping the last passage of its kind, revision and page (track) replaces it in place
 * with its question kept; frames (and regions) always go last; within 8, 4 pictures and 16,000 characters.
 */
export function basketAdd(list: readonly BasketPassage[], p: BasketPassage): { list: BasketPassage[]; result: AddResult } {
  const unchanged = (result: AddResult) => ({ list: [...list], result });
  if (list.some((q) => sameAs(q, p))) return unchanged('same');
  const last = list.at(-1);
  if (last !== undefined && growsLast(last, p)) {
    const next = [...list.slice(0, -1), { ...p, id: last.id, question: last.question } as BasketPassage];
    const { why } = fit(next);
    return why === null ? { list: next, result: 'replaced' } : unchanged(why);
  }
  const { why } = fit([...list, p]);
  return why === null ? { list: [...list, p], result: 'added' } : unchanged(why);
}

/** What tutor:ask carries of a passage: the item, the place, the words or the picture, and its question when it has one. */
export function toPassageInput(p: BasketPassage): PassageInput {
  const question = p.question === null ? {} : { question: p.question };
  switch (p.kind) {
    case 'text':
      return { kind: 'text', itemId: p.itemId, anchor: p.sel.anchor, text: p.sel.text, ...question };
    case 'cues':
      return { kind: 'cues', itemId: p.itemId, trackId: p.trackId, fromCue: p.fromCue, toCue: p.toCue, ...question };
    case 'frame': {
      const { atMs, decodedWidth, decodedHeight, image } = p.frame;
      return { kind: 'frame', itemId: p.itemId, atMs, decodedWidth, decodedHeight, image, ...question };
    }
  }
}

/** One line of a passage's question as the panel keeps it: trimmed, on one line, none when empty (spec 3.1). */
const oneLine = (question: string | null): string | null => {
  const q = (question ?? '').replace(/[\r\n]+/g, ' ').trim();
  return q === '' ? null : q;
};

export interface BasketStore {
  baskets: Record<BasketKey, BasketPassage[]>;
  /** The basket takes the passage's blob: address; one it does not keep is let go at once. */
  add(key: BasketKey, p: BasketPassage): AddResult;
  remove(key: BasketKey, id: string): void;
  setQuestion(key: BasketKey, id: string, question: string | null): void;
  /** The passages and, with them, their addresses: the sent turn lets them go when it goes. */
  take(key: BasketKey): BasketPassage[];
  /**
   * A failure before the answer (spec 3.2): the sent ones first, then what came meanwhile; over the limits, dropped from the end. Says what
   * stopped the dropped ones, null when all came back.
   */
  giveBack(key: BasketKey, sent: readonly BasketPassage[]): BasketRefusal | null;
  /** P-16: the session a new empty one became. */
  rekey(from: BasketKey, to: BasketKey): void;
  /** A material removed from its session or trashed (spec 3.2 end). */
  dropItem(itemId: string): void;
  /** A deleted session. */
  dropKey(key: BasketKey): void;
}

export function createBasketStore(): StoreApi<BasketStore> {
  return createStore<BasketStore>()((set, get) => {
    /** Sets one basket, an empty one not kept. */
    const put = (key: BasketKey, list: readonly BasketPassage[]): void =>
      set(({ baskets }) => {
        const { [key]: _old, ...rest } = baskets;
        return { baskets: list.length === 0 ? rest : { ...rest, [key]: [...list] } };
      });
    return {
      baskets: {},
      add: (key, p) => {
        const before = get().baskets[key] ?? [];
        const { list, result } = basketAdd(before, p);
        if (result === 'added' || result === 'replaced') {
          put(key, list);
          if (result === 'replaced') revoke(before.at(-1)!);
        } else {
          const url = urlOf(p);
          if (url !== null && !before.some((q) => urlOf(q) === url)) URL.revokeObjectURL(url);
        }
        return result;
      },
      remove: (key, id) => {
        const list = get().baskets[key] ?? [];
        const gone = list.filter((p) => p.id === id);
        if (gone.length === 0) return;
        revoke(...gone);
        put(key, list.filter((p) => p.id !== id));
      },
      setQuestion: (key, id, question) => {
        const list = get().baskets[key];
        if (list === undefined || !list.some((p) => p.id === id)) return;
        put(key, list.map((p) => (p.id === id ? { ...p, question: oneLine(question) } : p)));
      },
      take: (key) => {
        const list = get().baskets[key] ?? [];
        put(key, []);
        return list;
      },
      giveBack: (key, sent) => {
        const { kept, dropped, why } = fit([...sent, ...(get().baskets[key] ?? [])]);
        revoke(...dropped);
        put(key, kept);
        return why;
      },
      rekey: (from, to) => {
        if (from === to) return;
        const moved = get().baskets[from] ?? [];
        const { kept, dropped } = fit([...moved, ...(get().baskets[to] ?? [])]);
        revoke(...dropped);
        put(from, []);
        put(to, kept);
      },
      dropItem: (itemId) => {
        for (const [key, list] of Object.entries(get().baskets)) {
          const gone = list.filter((p) => p.itemId === itemId);
          if (gone.length === 0) continue;
          revoke(...gone);
          put(key, list.filter((p) => p.itemId !== itemId));
        }
      },
      dropKey: (key) => {
        revoke(...(get().baskets[key] ?? []));
        put(key, []);
      },
    };
  });
}

/** The window's one basket store. */
export const basketStore: StoreApi<BasketStore> = createBasketStore();

/** The key of the session a tab's tutor shows: its conversation, or for a new empty one the tab's own. */
export const basketKeyOf = (conversationId: string | null, tabId: string): BasketKey => conversationId ?? `new:${tabId}`;

const NONE: BasketPassage[] = [];

/** The basket of the session this tab's tutor shows: every tab that shows the session sees the same one. */
export function useBasket(): { key: BasketKey; passages: BasketPassage[] } {
  const tabId = useReaderScope().id;
  const conversationId = useTutorTab((s) => s.conversationId);
  const key = basketKeyOf(conversationId, tabId);
  const passages = useStore(basketStore, (s) => s.baskets[key] ?? NONE);
  return { key, passages };
}
