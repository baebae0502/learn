import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { useStore, type StoreApi } from 'zustand';
import { createFindStore, type FindStore } from './pdf/findStore';
import { createReaderStore, type ImageState, type ReaderStore } from './pdf/readerStore';
import { createVideoStore, type VideoProbe, type VideoStore } from './video/videoStore';
import { readWindowParams } from '../ui/platform';
import { createSelectionStore, type SelectionStore } from '../translation/useSelectionText';
import { createSecondaryPress, type SecondaryPress } from '../translation/secondaryPress';
import { createTranslationStore, type TranslationStore } from '../translation/store';
import { basketKeyOf, basketStore } from '../tutor/basketStore';
import { createAnnotateTab, type AnnotateTabStore } from '../annotations/annotateTab';
import { createTutorTabStore, forgetTutorTab, type TutorTabStore } from '../tutor/tutorStore';

/**
 * Everything one open document keeps on screen: its reader state, its find bar, its text selection and the translation of it,
 * its tutor panel's state, and the toolbar's page field. Several readers can be mounted at once; each has its own scope.
 */
export interface ReaderScope {
  readonly id: string;
  readonly reader: StoreApi<ReaderStore>;
  readonly find: StoreApi<FindStore>;
  /** The video reader's playback state (a video tab only; the others never touch it). */
  readonly video: StoreApi<VideoStore>;
  readonly selection: StoreApi<SelectionStore>;
  readonly translation: StoreApi<TranslationStore>;
  /** The tutor panel's own state for this tab (the session it shows, its live answer, the chooser asked for). */
  readonly tutor: StoreApi<TutorTabStore>;
  /** This tab's annotating: the tool, the selection, the popover, the card drawn on (never saved). */
  readonly annotate: AnnotateTabStore;
  /** The range a keyboard pick on the PDF stage holds (↩ and the ⇧ arrows), until a second ↩ or esc: not a pointer's selection, so no 300 ms read makes a mark of it. */
  readonly pick: { current: Range | null };
  /** The context press (a right-click, on the Mac ctrl+click) that is live, so the word the system selects under it is not read for the basket or made a mark. */
  readonly contextPress: SecondaryPress;
  /** Says a short sentence politely to a screen reader (the PDF stage's live region), set while that reader is mounted. */
  readonly say: { current: ((text: string) => void) | null };
  readonly pageField: { current: HTMLInputElement | null };
  /** The picture point at the image stage's centre (0–1), kept by the image reader as it moves; not state, so a scroll re-renders nothing. */
  readonly imageCentre: { current: { cx: number; cy: number } | null };
  /** Reads the video element of this tab for E2E (window.__learnVideo); set by the video reader while it is mounted. */
  readonly videoProbe: { current: (() => VideoProbe) | null };
}

export function createReaderScope(id: string): ReaderScope {
  return {
    id, reader: createReaderStore(), find: createFindStore(), video: createVideoStore(), selection: createSelectionStore(), translation: createTranslationStore(), tutor: createTutorTabStore(id), annotate: createAnnotateTab(), pick: { current: null }, contextPress: createSecondaryPress(), say: { current: null }, pageField: { current: null }, imageCentre: { current: null }, videoProbe: { current: null },
  };
}

/**
 * The scope of each tab's document, made on first ask and kept while the tab is open: a reader that left the mounted set and
 * comes back finds its history as it left it (spec 3.7). The view is made again, at the saved place, with a find and a translation
 * that start over: the view's teardown resets the find store and the reader's unmount the translation store.
 */
export const readerScopes = (() => {
  const all = new Map<string, ReaderScope>();
  return {
    get(id: string): ReaderScope {
      let scope = all.get(id);
      if (!scope) all.set(id, (scope = createReaderScope(id)));
      return scope;
    },
    /** The tab was closed or its item is gone for good. */
    drop(id: string): void {
      const scope = all.get(id);
      if (!scope) return;
      all.delete(id);
      forgetTutorTab(id, scope.tutor.getState());
      // The new empty session this tab showed is gone with it; the pictures of its basket go too.
      basketStore.getState().dropKey(basketKeyOf(null, id));
      if (active === scope) setActiveReaderScope(null);
    },
    ids: (): string[] => [...all.keys()],
    /** The scope of a tab already open, without making one. */
    peek: (id: string): ReaderScope | null => all.get(id) ?? null,
  };
})();

const Context = createContext<ReaderScope | null>(null);
/** Whether the reader around the component has the screen: a kept tab that is not shown stops watching sizes and playing. */
const ShownContext = createContext(true);

export function ReaderScopeProvider({ scope, shown = true, children }: { scope: ReaderScope; shown?: boolean; children: ReactNode }) {
  return (
    <Context.Provider value={scope}>
      <ShownContext.Provider value={shown}>{children}</ShownContext.Provider>
    </Context.Provider>
  );
}

export const useReaderShown = (): boolean => useContext(ShownContext);

let active: ReaderScope | null = null;
const listeners = new Set<() => void>();

export const activeReaderScope = (): ReaderScope | null => active;

/** The reader that has the screen: what the shell's toolbar, sidebar, panel and commands talk to. */
export function setActiveReaderScope(scope: ReaderScope | null): void {
  if (active === scope) return;
  active = scope;
  for (const fn of [...listeners]) fn();
}

export function subscribeActiveReaderScope(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Outside a reader, with no reader active: stores in their starting state. Made when first needed. */
let standby: ReaderScope | null = null;
const standbyScope = (): ReaderScope => (standby ??= createReaderScope(''));

/** The scope a plain function (no component) talks to: the active one, or the standby. */
export const currentScope = (): ReaderScope => active ?? standbyScope();

const noSubscription = (): (() => void) => () => undefined;

/** The scope of the reader around the component; outside any, the active one (re-rendering when that changes). */
export function useReaderScope(): ReaderScope {
  const own = useContext(Context);
  const current = useSyncExternalStore(own ? noSubscription : subscribeActiveReaderScope, activeReaderScope, activeReaderScope);
  return own ?? current ?? standbyScope();
}

/** The scope a component outside every reader follows, or null while none is active. */
export function useActiveReaderScope(): ReaderScope | null {
  return useSyncExternalStore(subscribeActiveReaderScope, activeReaderScope, activeReaderScope);
}

const identity = <T,>(x: T): T => x;

interface ScopedHook<S> {
  (): S;
  <U>(selector: (state: S) => U): U;
  /** Outside a component: the active scope's store. */
  getState(): S;
  setState(partial: Partial<S> | ((state: S) => Partial<S>)): void;
  subscribe(listener: (state: S, previous: S) => void): () => void;
}

function scopedHook<S>(pick: (scope: ReaderScope) => StoreApi<S>): ScopedHook<S> {
  const hook = <U,>(selector?: (state: S) => U): S | U => useStore(pick(useReaderScope()), (selector ?? identity) as (state: S) => S | U);
  return Object.assign(hook, {
    getState: () => pick(currentScope()).getState(),
    setState: (partial: Partial<S> | ((state: S) => Partial<S>)) => pick(currentScope()).setState(partial),
    subscribe: (listener: (state: S, previous: S) => void) => pick(currentScope()).subscribe(listener),
  }) as ScopedHook<S>;
}

export const useReader = scopedHook((s) => s.reader);
export const useFind = scopedHook((s) => s.find);
export const useVideoScoped = scopedHook((s) => s.video);
export const useSelection = scopedHook((s) => s.selection);
export const useTranslation = scopedHook((s) => s.translation);
export const useAnnotate = scopedHook((s) => s.annotate);

/** What a function outside the reader needs: the page field of the active reader. */
export const activePageField = (): HTMLInputElement | null => currentScope().pageField.current;

/**
 * E2E only: the reader store of whichever reader is active, in the shape of the store hook (`getState`, `subscribe`).
 * A subscriber also hears of a change of the active reader.
 */
export function learnReaderHook(): { getState(): ReaderStore; subscribe(fn: () => void): () => void } {
  return {
    getState: () => currentScope().reader.getState(),
    subscribe: (fn) => {
      let stop = currentScope().reader.subscribe(fn);
      const stopActive = subscribeActiveReaderScope(() => {
        stop();
        stop = currentScope().reader.subscribe(fn);
        fn();
      });
      return () => {
        stop();
        stopActive();
      };
    },
  };
}

/** What a test reads of a picture: its state, whose it is, and the point at the stage's centre. */
export type LearnImageState = ImageState & { itemId: string; cx: number; cy: number };

/** E2E only: the image reader of the active tab, or of the tab `itemId` (a hidden one too); null where no picture is open. */
export function learnImageHook(): { getState(itemId?: string): LearnImageState | null } {
  return {
    getState: (itemId) => {
      const scope = itemId === undefined ? currentScope() : readerScopes.peek(itemId);
      const image = scope?.reader.getState().image;
      if (!scope || !image) return null;
      const centre = scope.imageCentre.current ?? { cx: 0.5, cy: 0.5 };
      return { ...image, itemId: scope.id, cx: centre.cx, cy: centre.cy };
    },
  };
}

/** E2E only: the video of the active tab, or of the tab `itemId` (a hidden one too); null where no video reader is mounted. */
export function learnVideoHook(): { state(itemId?: string): (VideoProbe & { itemId: string }) | null } {
  return {
    state: (itemId) => {
      const scope = itemId === undefined ? currentScope() : readerScopes.peek(itemId);
      const read = scope?.videoProbe.current;
      return scope && read ? { ...read(), itemId: scope.id } : null;
    },
  };
}

declare global {
  interface Window {
    /** E2E only (the page's address carries e2e=1 in an unpackaged test run): lets tests drive the active reader's handle. */
    __learnReader?: ReturnType<typeof learnReaderHook>;
    /** E2E only: what the image reader shows. */
    __learnImage?: ReturnType<typeof learnImageHook>;
    /** E2E only: what the video reader shows and plays. */
    __learnVideo?: ReturnType<typeof learnVideoHook>;
    /** E2E only: whether the active reader holds a selection of its page (the range the translation pop-up and the tutor take). */
    __learnSelection?: { hasRange(): boolean };
  }
}
if (typeof window !== 'undefined' && readWindowParams(window.location.search).e2e) {
  window.__learnReader = learnReaderHook();
  window.__learnImage = learnImageHook();
  window.__learnVideo = learnVideoHook();
  window.__learnSelection = { hasRange: () => currentScope().selection.getState().range !== null };
}
