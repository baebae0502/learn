import { createStore, type StoreApi } from 'zustand/vanilla';
import type { EventBus, PDFLinkService, PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Quad, ReadingLocator, ReaderNav, ScrollModeName, SpreadModeName } from '@learn/domain';
import { emptyHistory, type History } from './history';
import type { OutlineCache } from './outlineCache';
import type { ImageZoom, Rotation, Size } from '../image/imageFit';

export type { ReaderNav };

/** A place of the page: what back and forward return to. */
export type PdfPlace = Pick<Extract<ReadingLocator, { kind: 'pdf' }>, 'pageIndex' | 'top' | 'left'>;

/** 1 is 100 %. */
export type ZoomValue = 'auto' | 'page-width' | 'page-fit' | number;

export interface PdfState {
  ready: boolean;
  /** Every page's size is known (pagesloaded): the fit is for the widest page, so the saved place is applied after it. */
  sized: boolean;
  /** The saved place is applied (or there was none): until then the page, the zoom and the rotation are the viewer's own start. */
  placed: boolean;
  pageNumber: number;
  pagesCount: number;
  scale: number;
  zoom: ZoomValue;
  rotation: 0 | 90 | 180 | 270;
  /** How the pages flow and pair up (a horizontal scroll has no spreads). */
  scroll: ScrollModeName;
  spread: SpreadModeName;
}

/** What the toolbar, the sidebar and the panels do to the open document, whoever mounts them. */
export interface PdfViewHandle {
  /** The one way to a page: pdf.js lands it flush and the room the mockup draws round it is added (viewers/pdf/placement). */
  place(target: { pageNumber: number; destArray?: unknown[] | null }): void;
  goToPage(pageNumber: number): void;
  /** A jump (a thumbnail, the page field): the place left is recorded for back, then the page is placed. */
  jumpToPage(pageNumber: number): void;
  /** The page a pressed citation points to (0-based), outlined for CITE_FLASH_MS (.cite-page): the page only, never a passage (spec 7). */
  flashPage(pageIndex: number): void;
  /**
   * A pressed paragraph chip (spec 7.7): the page's stored paragraph marked on its text layer for 3 s and the page scrolled so its first line is
   * a third down the stage. 'unmapped' where the stored range does not map onto the layer (the caller outlines the page).
   */
  markParagraph(pageIndex: number, paragraph: { from: number; to: number; head: string }): Promise<ParagraphMark>;
  /** An annotation of this document ringed for CITE_FLASH_MS (`--accent-ring`): the place an undo or a jump from the notes pane took the reader to (spec 7.5). */
  flashAnnotation(ids: string | readonly string[]): void;
  /**
   * A press in the notes pane (spec 8.3): the annotation's page by a jump (the place left is recorded for back), the annotation's top edge a third of the way
   * down the stage, its ring flashing for CITE_FLASH_MS, and it selected without its pop-over. `group`: a pen row's strokes, which flash and are selected together
   * (`id` is the topmost). Nothing happens for an id the store does not hold or one that is not on a page.
   */
  goToAnnotation(id: string, group?: readonly string[]): void;
  /** A pressed region picture (spec 3.11): its rectangle on its page outlined for CITE_FLASH_MS (.cite-region), the page going nowhere else. */
  flashRegion(pageIndex: number, quad: Quad): void;
  historyBack(): void;
  historyForward(): void;
  next(): void;
  previous(): void;
  setZoom(zoom: ZoomValue): void;
  /**
   * Puts the viewer where it was left: the rotation, the zoom, then the page and the place in it (a saved value without
   * them opens at the top of the page, zoomed to fit). Done in one step, so no frame shows another place. `at: 'page'`
   * places page `pageIndex` as a jump to it lands (a 본문 일치 row), in the saved rotation, zoom and modes.
   */
  restore(saved: Extract<ReadingLocator, { kind: 'pdf' }> | undefined, pageIndex: number, at?: 'saved' | 'page'): void;
  /** The pages flow another way: the page in view stays in view. Horizontal also ends any spread. Not a jump (no history). */
  setScroll(mode: ScrollModeName): void;
  setSpread(mode: SpreadModeName): void;
  zoomIn(): void;
  zoomOut(): void;
  rotate(delta: 90 | -90): void;
  document(): PDFDocumentProxy | null;
  viewer(): PDFViewer | null;
  eventBus(): EventBus | null;
  linkService(): PDFLinkService | null;
}

/**
 * What a paragraph press came to: 'drawn' the paragraph, 'unmapped' none (the page's outline is the fallback), 'superseded' a later press took over
 * (it draws its own mark, and nothing here must disturb it).
 */
export type ParagraphMark = 'drawn' | 'unmapped' | 'superseded';

/** How long flashPage outlines its page. */
export const CITE_FLASH_MS = 1500;

/**
 * Where a 본문 일치 row sends the reader once it is placed, and what its search then looks for. A PDF goes to a page, its find bar on one word
 * of the query (it finds a phrase); a video goes to a sentence's start with the query as typed (the reader narrows it to a word when that
 * sentence does not hold it whole, timeJump), its transcript search filled, in `track` (the subtitle's
 * asset when the video has several, else null: the one shown).
 */
export type PendingJump =
  // `paragraph`: a tutor answer's paragraph chip (spec 7.7) — the stored range of the page text and its head, which the reader moves onto
  // the text layer to mark it; without a match it falls back to the page outline.
  // `ring`: the chip that sent the reader here (its key and the revision it points into), which the tab that shows the place rings as the current one.
  | { kind: 'page'; pageIndex: number; query: string; paragraph?: { from: number; to: number; head: string }; ring?: { key: string; revisionId: string | null } }
  // `from`: a tutor answer's time chip — only the seek (the playback state stays, the transcript follows, its search is not touched), and
  // only into the revision the answer cited; a reader of another revision drops it.
  | { kind: 'time'; startMs: number; query: string; track: string | null; from?: { revisionId: string | null } }
  // A note row of 본문 일치 (spec 11.3): the reader goes to that annotation once its records are read — a PDF to its page (the notes pane's press: the
  // annotation's top edge, its flash, selected), a video or audio to its time, paused, with its row in the memos list chosen. No find bar, no transcript
  // search: the words are a note's, not a page's text. An annotation that is gone drops the jump.
  | { kind: 'annotation'; annotationId: string }
  // A check question (spec 13.8 — the tutor's 확인 문제로 저장했습니다 chip): the pane that lists it shown (필기, 시간 메모), its row chosen and flashed,
  // then the row's press (pressCardRow). A card that is gone drops the jump.
  | { kind: 'card'; cardId: string };

/**
 * Whether a reader keeps the page a 본문 일치 row left it: not once its document cannot be opened or shown, so a later open of
 * that tab (relinked, or mounted again) is the reader's own. A password asked for keeps it: the page shows once it opens.
 */
export const keepsPendingJump = (open: 'opening' | 'ready' | 'password' | 'failed', viewFailed: boolean): boolean => open !== 'failed' && !viewFailed;

export const INITIAL_PDF: PdfState = { ready: false, sized: false, placed: false, pageNumber: 1, pagesCount: 0, scale: 1, zoom: 'auto', rotation: 0, scroll: 'vertical', spread: 'none' };

/** Why the sidebar has no pages to list: the item is in the trash, asks for a password, has nothing to show, is a picture, or is a video that cannot be shown. */
export type NoPages = 'trashed' | 'locked' | 'none' | 'image' | 'noVideo' | 'noAudio';

/** The image reader's state: what its toolbar shows and what the commands need (a picture drawn is `shown`). */
export interface ImageState {
  status: 'loading' | 'shown' | 'error';
  zoom: ImageZoom;
  scale: number;
  rotation: Rotation;
  /** The picture's size as Chromium draws it at 0° (its EXIF orientation applied); null until it is decoded. */
  natural: Size | null;
}

/** What the commands do to the open picture. */
export interface ImageViewHandle {
  zoomIn(): void;
  zoomOut(): void;
  setZoom(z: ImageZoom): void;
  rotate(delta: 90 | -90): void;
}

export const INITIAL_IMAGE: ImageState = { status: 'loading', zoom: 'fit', scale: 1, rotation: 0, natural: null };

export interface ReaderStore {
  /** null while no PDF is open. */
  pdf: PdfState | null;
  handle: PdfViewHandle | null;
  /** null while no picture is open; its handle only once the picture is drawn. */
  image: ImageState | null;
  imageHandle: ImageViewHandle | null;
  /** Said by the host of the reader (the item's state) and by the PDF reader (the password): the sidebar shows the first. */
  noPages: Readonly<Record<'host' | 'reader', NoPages | null>>;
  /**
   * The back and forward list of this tab. It lives with the scope, so the view's teardown (a tab pushed out of the kept ones)
   * leaves it alone; a new run starts empty.
   */
  history: History<PdfPlace>;
  setHistory(h: History<PdfPlace>): void;
  /**
   * Left by a 본문 일치 row for this tab's reader: placed at that page when it first opens, or taken there by a jump when it
   * is already placed; then the find bar opens on the query. With the scope, so a tab whose view is not mounted gets it too.
   */
  pendingJump: PendingJump | null;
  setPendingJump(j: PendingJump | null): void;
  /**
   * The outline of the open document, resolved as far as the tutor or the outline pane has asked (outlineCache.ts); null until it is
   * loaded and once the document goes.
   */
  outline: OutlineCache | null;
  setOutline(c: OutlineCache | null): void;
  setNoPages(source: 'host' | 'reader', reason: NoPages | null): void;
  setPdf(p: Partial<PdfState> | null): void;
  setHandle(h: PdfViewHandle | null): void;
  /**
   * 영역 붙이기's mode (spec 4.2): the cross cursor, no text selection, the guide bar and the drag layer. A transient state of this tab, never
   * saved; ended by a capture, esc, a change of tab, the tutor leaving the screen, a zoom or a turn.
   */
  regionMode: boolean;
  setRegionMode(on: boolean): void;
  setImage(p: Partial<ImageState> | null): void;
  setImageHandle(h: ImageViewHandle | null): void;
}

/** One reader's state; the store of each document is made with its scope (viewers/readerScope). */
export function createReaderStore(): StoreApi<ReaderStore> {
  return createStore<ReaderStore>()((set) => ({
    pdf: null,
    handle: null,
    image: null,
    imageHandle: null,
    noPages: { host: null, reader: null },
    history: emptyHistory<PdfPlace>(),
    setHistory: (history) => set({ history }),
    pendingJump: null,
    setPendingJump: (pendingJump) => set({ pendingJump }),
    outline: null,
    setOutline: (outline) => set({ outline }),
    setNoPages: (source, reason) => set((s) => (s.noPages[source] === reason ? s : { noPages: { ...s.noPages, [source]: reason } })),
    setPdf: (p) => set((s) => ({ pdf: p === null ? null : { ...(s.pdf ?? INITIAL_PDF), ...p } })),
    setHandle: (handle) => set({ handle }),
    regionMode: false,
    setRegionMode: (regionMode) => set((s) => (s.regionMode === regionMode ? s : { regionMode })),
    setImage: (p) => set((s) => ({ image: p === null ? null : { ...(s.image ?? INITIAL_IMAGE), ...p } })),
    setImageHandle: (imageHandle) => set({ imageHandle }),
  }));
}

export { useReader } from '../readerScope';
