import type { StoreApi } from 'zustand/vanilla';
import { UNSAVED_EXPORT_MAX_CHARS, type AnnotationRecord } from '@learn/domain';
import { unwrap } from '../api';
import { registerFlusher } from '../inspector/editGuard';
import { annotationsStore, type AnnotationsState } from './annotationStore';

/** The page has this long to send everything; main's gate waits 3 s for the whole answer (M/edit-flush.ts FLUSH_TIMEOUT_MS). */
export const FLUSH_ALL_MS = 2500;
/** A closing tab waits at most this long for its item (spec 7.8). */
export const CLOSE_WAIT_MS = 3000;
/** The id a record that was never stored carries in the export file: the file's schema wants a uuid in `anchorId` and only the database makes the real one. */
const NO_ANCHOR = '00000000-0000-4000-8000-000000000000';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type FlushAnswer = 'saved' | 'clean' | 'unsaved';
export interface UnsavedSummary {
  count: number;
  items: Array<{ itemId: string; title: string }>;
}
/** The file 임시 내보내기 writes (domain `unsavedExportSchema`). */
interface UnsavedFile {
  format: 'learn-unsaved-annotations';
  formatVersion: 1;
  exportedAt: string;
  item: { id: string; title: string };
  ops: ReturnType<AnnotationsState['unsavedOps']>;
  annotations: AnnotationRecord[];
}

export interface FlushDeps {
  store: StoreApi<AnnotationsState>;
  /** The item's title as the library lists it; undefined when the list does not have it. */
  titleOf(itemId: string): string | undefined;
  nowIso(): string;
  /** `annotations:exportUnsaved`: the save panel and the write; null when the panel was cancelled. */
  exportFile(itemId: string, payload: UnsavedFile): Promise<{ path: string } | null>;
}

export interface Flush {
  /** Sends every item's waiting changes and answers: saved (something was sent), clean (nothing was waiting), unsaved (something is still not on disk). */
  flushAll(timeoutMs?: number): Promise<FlushAnswer>;
  /** What is not on disk now: how many annotations, in which items. */
  unsavedSummary(): UnsavedSummary;
  /** 임시 내보내기 of one item: 'cancelled' when its panel was cancelled or it has nothing unsaved. Rejects with main's error when the write failed. */
  exportUnsaved(itemId: string): Promise<'saved' | 'cancelled'>;
  /**
   * `close()` runs once the items' waiting changes are sent, after at most 3 s whatever the outcome (an item with nothing waiting does not
   * wait: `close` runs in the same turn). Then each item the window has nothing more to send for is let go of; one that still has is kept, with its chip.
   */
  closeAfterFlush(itemIds: readonly string[], close: () => void): void;
  /** The item's tab is waiting for its annotations to be sent before it closes (a quiet busy state; a second close of it is ignored meanwhile). */
  isClosing(itemId: string): boolean;
  subscribeClosing(listener: () => void): () => void;
  /** Sends the waiting changes of these items (null: every item the window has read), up to 3 s, whatever the outcome: before the items go to the trash (spec 7.2). */
  flushItems(itemIds: readonly string[] | null, timeoutMs?: number): Promise<void>;
}

export function createFlush(deps: FlushDeps): Flush {
  const waiting = (itemId: string): boolean => {
    const it = deps.store.getState().items[itemId];
    return !!it && (it.pending.length > 0 || it.inFlight.length > 0 || it.save.unsaved > 0);
  };
  const loaded = (): string[] => Object.keys(deps.store.getState().items);
  const nothingLeft = (itemId: string): boolean => {
    const it = deps.store.getState().items[itemId];
    return !it || (it.pending.length === 0 && it.inFlight.length === 0 && it.save.unsaved === 0);
  };

  const flushItems = async (itemIds: readonly string[] | null, timeoutMs = CLOSE_WAIT_MS): Promise<void> => {
    const ids = (itemIds ?? loaded()).filter(waiting);
    await Promise.all(ids.map((id) => deps.store.getState().flushItem(id, timeoutMs)));
  };

  const closing = new Set<string>();
  const listeners = new Set<() => void>();
  const tell = (): void => listeners.forEach((l) => l());

  return {
    async flushAll(timeoutMs = FLUSH_ALL_MS) {
      const ids = loaded().filter(waiting);
      if (ids.length === 0) return 'clean';
      const answers = await Promise.all(ids.map((id) => deps.store.getState().flushItem(id, timeoutMs)));
      return answers.every((a) => a === 'saved') && ids.every(nothingLeft) ? 'saved' : 'unsaved';
    },

    unsavedSummary() {
      const items = Object.values(deps.store.getState().items).filter((it) => it.save.unsaved > 0);
      return { count: items.reduce((n, it) => n + it.save.unsaved, 0), items: items.map((it) => ({ itemId: it.itemId, title: deps.titleOf(it.itemId) ?? '' })) };
    },

    async exportUnsaved(itemId) {
      const state = deps.store.getState();
      const it = state.items[itemId];
      if (!it || it.save.unsaved === 0) return 'cancelled';
      const ops = state.unsavedOps(itemId);
      const touched = new Set(ops.map((o) => (o.op === 'create' ? o.annotation.id : o.id)));
      const annotations = [...it.records.values()].filter((r) => touched.has(r.id)).map((r) => (UUID.test(r.anchorId) ? r : { ...r, anchorId: NO_ANCHOR }));
      const file: UnsavedFile = {
        format: 'learn-unsaved-annotations', formatVersion: 1, exportedAt: deps.nowIso(), item: { id: itemId, title: deps.titleOf(itemId) ?? '' }, ops, annotations,
      };
      // Past main's cap the cards' pictures are left out (each up to 1.4 MB of base64): the file is for a person, and the words and places are
      // what must not be lost.
      const fitted: UnsavedFile = JSON.stringify(file).length <= UNSAVED_EXPORT_MAX_CHARS ? file : {
        ...file,
        ops: ops.map((o) => {
          if (o.op !== 'create' || o.annotation.image === undefined) return o;
          const { image: _left, ...annotation } = o.annotation;
          return { ...o, annotation };
        }),
      };
      return (await deps.exportFile(itemId, fitted)) === null ? 'cancelled' : 'saved';
    },

    closeAfterFlush(itemIds, close) {
      // A second close of a tab that is already waiting (a double click) would only start a second wait.
      if (itemIds.some((id) => closing.has(id))) return;
      const done = (): void => {
        for (const id of itemIds) closing.delete(id);
        try {
          close();
        } finally {
          // A close that throws must not leave the tab dimmed: the views are told either way.
          tell();
        }
        // After the close, so the views that were showing the item are gone before its store is.
        setTimeout(() => {
          for (const id of itemIds) if (nothingLeft(id)) deps.store.getState().drop(id);
        }, 0);
      };
      if (!itemIds.some(waiting)) {
        done();
        return;
      }
      for (const id of itemIds) closing.add(id);
      tell();
      void flushItems(itemIds, CLOSE_WAIT_MS).then(done, done);
    },

    isClosing: (itemId) => closing.has(itemId),
    subscribeClosing(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    flushItems,
  };
}

/** The titles come from the library list (MainWindow); until it says, an item is named by nothing. */
let titleOf: (itemId: string) => string | undefined = () => undefined;

const window_ = createFlush({
  store: annotationsStore,
  titleOf: (id) => titleOf(id),
  nowIso: () => new Date().toISOString(),
  exportFile: (itemId, payload) => unwrap(window.learn.annotations.exportUnsaved({ itemId, payload })),
});

export const flushAll = (timeoutMs?: number): Promise<FlushAnswer> => window_.flushAll(timeoutMs);
export const unsavedSummary = (): UnsavedSummary => window_.unsavedSummary();
export const exportUnsaved = (itemId: string): Promise<'saved' | 'cancelled'> => window_.exportUnsaved(itemId);
export const isClosing = (itemId: string): boolean => window_.isClosing(itemId);
export const subscribeClosing = (listener: () => void): (() => void) => window_.subscribeClosing(listener);
export const closeAfterFlush = (itemIds: readonly string[], close: () => void): void => window_.closeAfterFlush(itemIds, close);
export const flushItems = (itemIds: readonly string[] | null, timeoutMs?: number): Promise<void> => window_.flushItems(itemIds, timeoutMs);

declare global {
  interface Window {
    /** Main's quit gate reads these through executeJavaScript (M/edit-flush.ts UNSAVED_SCRIPT, exportScript). */
    __learnUnsaved?: () => UnsavedSummary;
    __learnExportUnsaved?: (itemId: string) => Promise<'saved' | 'cancelled'>;
  }
}

/** The window's flush for a close or a quit: main's gate runs it with the editor's, and reads the count and exports through the two globals. Returns the stop. */
export function startAnnotationFlush(titles: (itemId: string) => string | undefined): () => void {
  titleOf = titles;
  window.__learnUnsaved = unsavedSummary;
  window.__learnExportUnsaved = exportUnsaved;
  const off = registerFlusher(() => flushAll());
  return () => {
    off();
    delete window.__learnUnsaved;
    delete window.__learnExportUnsaved;
    titleOf = () => undefined;
  };
}
