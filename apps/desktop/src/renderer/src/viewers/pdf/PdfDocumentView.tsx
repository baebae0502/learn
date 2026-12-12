import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileX } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { ANNOTATION_LIMITS, type AnnotationRecord, type NoteBody, type Quad, type ShowContextMenuInput, type ScrollModeName, type SpreadModeName } from '@learn/domain';
import { t } from '../../strings';
import { Icon } from '../../ui/Icon';
import { pdfViewerModule, pdfjs } from '../pdfjs';
import { currentPlatform, readWindowParams } from '../../ui/platform';
import { isContextPress } from '../../translation/secondaryPress';
import { watchDevicePixelRatio } from './displayChange';
import { CITE_FLASH_MS, INITIAL_PDF, useReader, type ParagraphMark, type PdfPlace, type PdfViewHandle, type ZoomValue } from './readerStore';
import { drawAttached, type MarkViewport } from './attachedMark';
import { drawRegionRing, drawRegions } from './regionMark';
import { drawParagraph, mapParagraph, normalizedRuns, paragraphScroll } from './paragraphMark';
import { noteGround, pageNotePoint, type NoteGround } from './pageNotePlace';
import { drawPageAnnotations } from './annotationLayer';
import { annotationBounds, edgeTop, stageDelta, type AnnotationBounds } from './annotationFocus';
import { attachPen, type PenDeps } from './penInput';
import { createEraserSession, deletesOf, type EraserSession } from './eraser';
import { drawColorNow, inkSizeNow } from '../../annotations/drawSettings';
import { annotationsStore } from '../../annotations/annotationStore';
import { releaseSelection } from '../../annotations/annotateSelection';
import { hitAnnotation } from '../../annotations/hitTest';
import { closePopover, openPopover } from '../../annotations/annotateTab';
import { startNote } from '../../annotations/startNote';
import { layerModel, pageTextOf, rangeOf, textRects, type PageView } from './selectionAnchor';
import { wordUnder } from './contextWord';
import { dropOutline } from './outlineCache';
import { goBack, goForward, recordJump } from './history';
import { linkHistory } from './historyAdapter';
import { usePageColor } from './usePageColor';
import { usePinchZoom } from './usePinchZoom';
import { useReaderScope, useReaderShown } from '../readerScope';
import { useCommands } from '../../commands/CommandProvider';
import { runPicked } from '../../commands/registry';
import { api, unwrap } from '../../api';
import { showToast } from '../../ui/toasts';
import { basketKeyOf, basketStore, regionsOnPage, spansOnPage } from '../../tutor/basketStore';
import { fitScale, tallestHeight, widestPage, type FitLayout, type FitMode } from './fit';
import { roomAfterJump } from './placement';
import { spreadStep } from './spread';
import { nextZoom } from './zoom';

type Rotation = 0 | 90 | 180 | 270;
const PRESETS: readonly string[] = ['auto', 'page-width', 'page-fit'];
const isFitMode = (z: unknown): z is FitMode => typeof z === 'string' && PRESETS.includes(z);

/** The zoom a scalechanging event stands for: a preset keeps its name, anything else is the number. */
const zoomOf = (presetValue: string | undefined, scale: number): ZoomValue =>
  presetValue && PRESETS.includes(presetValue) ? (presetValue as ZoomValue) : scale;

/**
 * Owns the pdf.js viewer for one open document: the scroll container, the pages, the text and link layers. The viewer
 * fills the store (state and handle) for whatever else the reader mounts; React never renders into the pages.
 */
export function PdfDocumentView({ doc, revisionId, restored, onFailed, onScroller }: { doc: PDFDocumentProxy; revisionId: string; restored: boolean; onFailed(): void; onScroller?(node: HTMLElement | null): void }) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  /** The scroller is known to the reader (its find bar's scroll bar watch) as it mounts and as it goes, so a view that attaches again is watched again. */
  const setScroller = useCallback(
    (node: HTMLDivElement | null) => {
      scrollRef.current = node;
      onScroller?.(node);
    },
    [onScroller],
  );
  const viewerRef = useRef<HTMLDivElement>(null);
  const [pageDivs, setPageDivs] = useState<ReadonlyMap<number, HTMLElement>>(new Map());
  const [rendered, setRendered] = useState(0);
  const scope = useReaderScope();
  const pdf = useReader((s) => s.pdf);
  // The command environment the native menus' picks run in (the selection menu and the annotation menu, spec 5.5).
  const { env } = useCommands();
  const envRef = useRef(env);
  envRef.current = env;
  const { resolved: pageColor } = usePageColor();
  usePinchZoom(scrollRef);
  /** The page colour the annotations are drawn for, read by the viewer's callbacks; a change draws the pages' annotations again. */
  const pageColorRef = useRef(pageColor);
  pageColorRef.current = pageColor;
  const redrawAnnotations = useRef<(() => void) | null>(null);
  useEffect(() => redrawAnnotations.current?.(), [pageColor]);
  /** The saved place is applied (PdfReader): until then a change of the stage's size is the stage settling, not a reason to fit again. */
  const restoredRef = useRef(restored);
  restoredRef.current = restored;
  /**
   * A kept tab that is not shown is display: none: its stage measures 0 and its scroll offset is lost with its box. Read by the
   * observers (set while rendering, so a callback in the same frame as the change already sees it) and by the view's own
   * hook, which the effect below calls when the tab is hidden or shown.
   */
  const shown = useReaderShown();
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const onShown = useRef<((shown: boolean) => void) | null>(null);
  useLayoutEffect(() => onShown.current?.(shown), [shown]);

  useEffect(() => {
    const container = scrollRef.current;
    const viewerEl = viewerRef.current;
    if (!container || !viewerEl) return;
    let cancelled = false;
    let teardown: (() => void) | null = null;
    const fail = (e: unknown) => {
      if (cancelled) return;
      console.warn(`[pdf] open/render failed: ${(e as Error)?.name ?? 'Error'}`);
      onFailed();
    };
    const store = scope.reader.getState();
    void Promise.all([pdfViewerModule(), pdfjs()])
      .then(([viewerLib, lib]) => {
        if (cancelled) return;
        const { EventBus, PDFFindController, PDFLinkService, PDFViewer, LinkTarget, ScrollMode, SpreadMode } = viewerLib;
        const SCROLL_OF: Record<ScrollModeName, number> = { vertical: ScrollMode.VERTICAL, horizontal: ScrollMode.HORIZONTAL, page: ScrollMode.PAGE };
        const SPREAD_OF: Record<SpreadModeName, number> = { none: SpreadMode.NONE, odd: SpreadMode.ODD, even: SpreadMode.EVEN };
        /** The modes the viewer is in (it can refuse a scroll mode, a document with too many pages), by name. */
        const scrollNow = (): ScrollModeName => (viewer.scrollMode === ScrollMode.HORIZONTAL ? 'horizontal' : viewer.scrollMode === ScrollMode.PAGE ? 'page' : 'vertical');
        const spreadNow = (): SpreadModeName => (viewer.spreadMode === SpreadMode.ODD ? 'odd' : viewer.spreadMode === SpreadMode.EVEN ? 'even' : 'none');
        /** The class goes with the mode in the same call: a jump right after the change must measure the new layout, which a rendered attribute would not give. */
        const markScroll = () => viewerEl.classList.toggle('scrollPage', viewer.scrollMode === ScrollMode.PAGE);
        const layoutNow = (): FitLayout => ({ flow: scrollNow(), columns: spreadNow() === 'none' ? 1 : 2 });
        /**
         * The stage as a text layer's notice found it, before any listener ran: pdf.js's late focus of a link's target (an internal
         * listener, run first) scrolls it, and a scroll made in the same task as the notice has no scroll event yet. Null outside
         * that notice and while the tab is hidden. The bus takes no new own property, so its dispatch is overridden in a subclass.
         */
        let stageAtLayer: { top: number; left: number } | null = null;
        const stageNow = () => ({ top: container.scrollTop, left: container.scrollLeft });
        class StageEventBus extends EventBus {
          override dispatch(name: string, data: object): void {
            if (name !== 'textlayerrendered') {
              super.dispatch(name, data);
              return;
            }
            stageAtLayer = shownRef.current ? stageNow() : null;
            try {
              super.dispatch(name, data);
            } finally {
              stageAtLayer = null;
            }
          }
        }
        const eventBus = new StageEventBus();
        const linkService = new PDFLinkService({ eventBus, externalLinkTarget: LinkTarget.BLANK });
        // The controller searches the document's text whether or not the find bar is open; the bar only asks and shows.
        const findController = new PDFFindController({ linkService, eventBus, updateMatchesCountOnProgress: true });
        // pdf.js disconnects its own container observer and scroll listener when this aborts (the end of the view, in teardown).
        // The option is read by pdf_viewer.mjs 6.4.299 (BaseViewer) but missing from its typings, hence the spread.
        const lifetime = new AbortController();
        const viewer = new PDFViewer({
          ...{ abortSignal: lifetime.signal },
          container,
          findController,
          viewer: viewerEl,
          eventBus,
          linkService,
          textLayerMode: 1,
          annotationMode: lib.AnnotationMode.ENABLE,
        });
        linkService.setViewer(viewer);
        const doneOnce = new Set<number>();
        /** One host element per page that failed: pdf.js empties a page's div when it redraws it, so React renders into a host it can still find. */
        const failed = new Map<number, HTMLElement>();
        /** The pages that failed once and were drawn again: a second failure is shown, a success makes the next failure a first one. */
        const redrawn = new Set<number>();
        /**
         * A fit mode is sized here, not by pdf.js: its fit keeps no room round the page when page borders are off, and the mockup
         * keeps 24 on every side (fit.ts). The number goes in as the viewer's scale; the preset keeps its name in the store, and
         * the scalechanging of this very assignment (it carries no preset) is not read as a zoom the reader chose.
         */
        let fitting: FitMode | null = null;
        /**
         * The place the stage's top edge is at: the page and how far down it, as a share of the page's height. A point of the page
         * does not do for a quarter turn (the corner at the stage's top left is another corner afterwards); a share of the height
         * is the same on a turned page. Room above the page (its margin showing) is kept in pixels.
         */
        const placeInPage = (): { pageNumber: number; share: number; above: number } | null => {
          const div = viewer.getPageView(viewer.currentPageNumber - 1)?.div;
          if (!div?.clientHeight) return null;
          const into = container.scrollTop - (div.offsetTop + div.clientTop);
          return { pageNumber: viewer.currentPageNumber, share: Math.max(0, into) / div.clientHeight, above: Math.min(0, into) };
        };
        let turningFrom: { pageNumber: number; share: number; above: number } | null = null;
        /** Every page's size is known from pagesloaded on; before it the views hold the first page's size. */
        let pagesLoaded = false;
        const widestShown = () => {
          const turned = viewer.pagesRotation % 180 !== 0;
          const sizes: { width: number; height: number }[] = [];
          for (let i = 0; i < viewer.pagesCount; i++) {
            const v = viewer.getPageView(i);
            if (!v?.width || !v.scale) continue;
            const [w, h] = [v.width / v.scale, v.height / v.scale];
            sizes.push(turned ? { width: h, height: w } : { width: w, height: h });
          }
          const widest = widestPage(sizes, viewer.pagesRotation as Rotation);
          // A row of pages (and a page at a time) is fitted to the stage's height by its tallest page, so no taller page spills past the stage.
          return scrollNow() !== 'vertical' ? { width: widest.width, height: tallestHeight(sizes, viewer.pagesRotation as Rotation) } : widest;
        };
        /** A fit asked for while the tab is hidden (its stage measures nothing): done once it is shown. */
        let fitWhenShown: FitMode | null = null;
        const fitTo = (mode: FitMode, again = true) => {
          if (!shownRef.current) {
            fitWhenShown = mode;
            return;
          }
          const view = viewer.getPageView(viewer.currentPageNumber - 1);
          if (!view?.width || !view.scale) return;
          const [width, height] = [container.clientWidth, container.clientHeight];
          // Auto and page width are sized to the widest page once every page's size is known, so no page needs the stage to scroll
          // sideways; before that, and for the whole-page fit, it is the page in view.
          const size = pagesLoaded && mode !== 'page-fit' ? widestShown() : { width: view.width / view.scale, height: view.height / view.scale };
          const scale = fitScale(mode, { width, height }, size, layoutNow());
          fitting = mode;
          try {
            viewer.currentScale = scale;
          } finally {
            fitting = null;
          }
          store.setPdf({ scale: viewer.currentScale, zoom: mode });
          // The new scale can bring the stage's scroll bar (or take it away), which changes the room the fit was computed for: once more,
          // for the size the stage has now. Only once: the bar cannot depend on this second scale in a way the first did not settle.
          if (again && (container.clientWidth !== width || container.clientHeight !== height)) fitTo(mode, false);
        };
        /**
         * Every jump to a page runs through here: pdf.js lands the page flush at the stage's edge and the room the mockup draws
         * round it (placement.ts) is added after. The viewer's own calls that pass allowNegativeOffset (a zoom keeping its place)
         * are left as they are; links and the outline reach this through the link service.
         */
        const scrollPageIntoView = viewer.scrollPageIntoView.bind(viewer);
        let jumped: { pageNumber: number; scrollTop: number; scrollLeft: number } | null = null;
        // The scroll offset of the shown stage, kept to put back: a box that was display: none starts at 0 when it is shown again.
        let scrolled = { top: 0, left: 0 };
        const jump = (args: Parameters<typeof scrollPageIntoView>[0], keepTop: boolean, keepLeft: boolean) => {
          scrollPageIntoView({ ...args, allowNegativeOffset: true });
          const div = viewer.getPageView(args.pageNumber - 1)?.div;
          const first = viewer.getPageView(0)?.div;
          if (!div || !first) return;
          const top = div.offsetTop + div.clientTop;
          const left = div.offsetLeft + div.clientLeft;
          const scroll = scrollNow();
          const flow = scroll === 'horizontal' ? 'horizontal' : 'vertical';
          const next = roomAfterJump({
            flow,
            page: { top, left, width: div.clientWidth, height: div.clientHeight },
            // A page at a time has one page in the tree, so none is the first row: each has 12 above it, as the fit leaves.
            firstRow: scroll !== 'page' && (flow === 'horizontal' ? Math.abs(left - (first.offsetLeft + first.clientLeft)) : Math.abs(top - (first.offsetTop + first.clientTop))) <= 1,
            stage: { scrollTop: container.scrollTop, scrollLeft: container.scrollLeft, width: container.clientWidth, height: container.clientHeight },
            keepTop,
            keepLeft,
          });
          if (next.scrollTop !== container.scrollTop) container.scrollTop = next.scrollTop;
          if (next.scrollLeft !== container.scrollLeft) container.scrollLeft = next.scrollLeft;
          jumped = { pageNumber: args.pageNumber, scrollTop: container.scrollTop, scrollLeft: container.scrollLeft };
          // The landing is where the stage is now, as place() leaves it: a text layer that arrives before this scroll is reported is no move away.
          if (shownRef.current) scrolled = { top: container.scrollTop, left: container.scrollLeft };
        };
        /** A link that names a point of the page (an XYZ with a top or a left) is kept at that point. */
        const pointOf = (dest: unknown): { top: boolean; left: boolean } => {
          const d = Array.isArray(dest) ? (dest as unknown[]) : null;
          const xyz = (d?.[1] as { name?: string } | undefined)?.name === 'XYZ';
          return { top: xyz && d![3] != null, left: xyz && d![2] != null };
        };
        viewer.scrollPageIntoView = (args) => {
          if (args.allowNegativeOffset) return scrollPageIntoView(args);
          const keep = pointOf(args.destArray);
          jump(args, keep.top, keep.left);
          // pdf.js records the place a zoom keeps (its location) only in the frame after its scroll event: a zoom before then kept the
          // place from before the move and took the reader back there (Mac run 42451371771: ↓ at 125 %, 100 %, ↓ stayed on page 2). The
          // location is taken now, as its update() would take it — and only the location: update() also makes the most visible page the
          // current one in a row or a spread, an earlier page at the document's end, where the stage cannot move, so the last page was
          // never reached.
          const { first } = viewer._getVisiblePages() as { first?: unknown };
          if (first) {
            viewer._updateLocation(first);
            // And reported now, as update() reports it a frame later: the reader's place is saved from that report, so a quit or a
            // closed tab in the frame after a turn kept the page from before it. Only the report: no current page is picked, as above.
            eventBus.dispatch('updateviewarea', { source: viewer, location: viewer._location });
          }
        };
        const place: PdfViewHandle['place'] = ({ pageNumber, destArray }) => {
          if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > viewer.pagesCount) return;
          // Any placed move (the chevrons, a page field, back and forward) leaves a pending link jump behind.
          leaveLink();
          viewer.scrollPageIntoView({ pageNumber, destArray: destArray ?? undefined });
          // What a late focus of an abandoned page goes back to: the stage as this move left it, not the last scroll event's.
          scrolled = { top: container.scrollTop, left: container.scrollLeft };
        };
        /**
         * The place the reader is at, read from the viewer now (a scroll's report can still be on its way). Back and forward
         * write it into the list before they leave it, and a jump writes it before it goes.
         */
        let reported: PdfPlace | null = null;
        eventBus.on('updateviewarea', (e: { location: { pageNumber: number; top: number; left: number } }) => {
          reported = { pageIndex: e.location.pageNumber - 1, top: e.location.top, left: e.location.left };
        });
        const hereNow = (): PdfPlace | null => {
          // Before the saved place is applied the viewer reports its own start (page 1): that is no place of the reader's.
          if (!scope.reader.getState().pdf?.placed) return null;
          viewer.update();
          return reported;
        };
        const recordHere = () => {
          const here = hereNow();
          if (here) store.setHistory(recordJump(scope.reader.getState().history, here));
        };
        /**
         * pdf.js focuses the target page's text layer once it is drawn (goToDestination's one-shot listener, an internal one that runs
         * before ours), and the browser scrolls the focused page into view. A reader who has already left that jump (back, forward,
         * another jump) must not be taken to it by a text layer that was slow: the page is remembered here, and when its layer arrives
         * the scroll goes back to where the stage was when the notice came, before that focus moved it (stageAtLayer).
         */
        let linkTarget: number | null = null;
        const abandoned = new Set<number>();
        const leaveLink = () => {
          if (linkTarget !== null) abandoned.add(linkTarget);
          linkTarget = null;
          jumped = null;
          // A chip's paragraph still on its way (its page's text comes from the worker) is left too: drawn late, it scrolled the reader
          // back to the paragraph after back, forward or another jump had taken it elsewhere (CI 47986700431: back to page 1, then 41).
          markTurn += 1;
        };
        eventBus.on('textlayerrendered', (e: { pageNumber: number }) => {
          // The last scroll event can be older than the stage: a scroll set in the task this notice came in is reported next frame.
          const here = stageAtLayer ?? scrolled;
          if (linkTarget === e.pageNumber) {
            linkTarget = null;
            // A scroll of the reader's own since the jump (wheel, scroll bar, keys) leaves the link as a move of ours does.
            const landed = jumped?.pageNumber === e.pageNumber ? jumped : null;
            if (landed && (Math.abs(here.top - landed.scrollTop) > 2 || Math.abs(here.left - landed.scrollLeft) > 2)) {
              abandoned.add(e.pageNumber);
              jumped = null;
            }
          }
          if (!abandoned.delete(e.pageNumber) || !shownRef.current) return;
          container.scrollTop = here.top;
          container.scrollLeft = here.left;
        });
        const step = (direction: 'back' | 'forward') => {
          const here = hereNow();
          if (!here) return;
          leaveLink();
          const moved = (direction === 'back' ? goBack : goForward)(scope.reader.getState().history, here);
          if (!moved) return;
          store.setHistory(moved.history);
          const { pageIndex, top, left } = moved.target;
          // A point, so a place inside a page comes back exactly (placement.ts keeps what a link names).
          place({ pageNumber: pageIndex + 1, destArray: [null, { name: 'XYZ' }, left ?? 0, top ?? null, null] });
        };
        linkService.setHistory(
          linkHistory({
            jump: (pageNumber) => {
              leaveLink();
              linkTarget = pageNumber;
              recordHere();
            },
            back: () => step('back'),
            forward: () => step('forward'),
          }),
        );
        const stepPage = (direction: 'next' | 'previous') => {
          const target = spreadStep(viewer.currentPageNumber, viewer.pagesCount, spreadNow(), direction);
          if (target !== null) place({ pageNumber: target });
        };
        /**
         * Another scroll or spread mode. The spread goes first (a horizontal flow has none), then the flow; the page in view stays in
         * view with the room the mockup draws, and a fit is sized again for the new layout. No jump: nothing is recorded for back.
         */
        const setModes = (scroll: ScrollModeName, spread: SpreadModeName) => {
          const page = viewer.currentPageNumber;
          const zoom = scope.reader.getState().pdf?.zoom;
          leaveLink();
          viewer.spreadMode = SPREAD_OF[scroll === 'horizontal' ? 'none' : spread];
          viewer.scrollMode = SCROLL_OF[scroll];
          markScroll();
          store.setPdf({ scroll: scrollNow(), spread: spreadNow() });
          if (isFitMode(zoom)) fitTo(zoom);
          if (page >= 1 && page <= viewer.pagesCount) jump({ pageNumber: page }, false, false);
          viewer.update();
        };
        /** The page a pressed citation outlines for a moment, and the timer that takes the outline off. */
        let flashed: { div: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null;
        const unflash = () => {
          if (flashed === null) return;
          clearTimeout(flashed.timer);
          flashed.div.classList.remove('cite-page');
          flashed = null;
        };
        /** The rectangle a pressed region picture outlines, and the timer that takes the outline off. */
        let ringed: { off: () => void; timer: ReturnType<typeof setTimeout> } | null = null;
        const unring = () => {
          if (ringed === null) return;
          clearTimeout(ringed.timer);
          ringed.off();
          ringed = null;
        };
        /** The paragraph a pressed chip marks for a moment, and what takes its mark off. */
        let paragraphMark: (() => void) | null = null;
        const unpara = () => {
          paragraphMark?.();
          paragraphMark = null;
        };
        let markTurn = 0;
        /**
         * The reader shows page `pageIndex` now: it is the page most in view (a spread's pages tie), as pdf.js picks the current page, but
         * read from the stage at this moment — pdf.js updates its current page in a frame after the scroll, which a mark can run before.
         * Not the scroll offset: a refit for a new stage size moves that and keeps the page.
         */
        const showsPage = (pageIndex: number): boolean => {
          const { views } = viewer._getVisiblePages() as { views: Array<{ id: number; percent: number }> };
          const most = views[0]?.percent;
          return views.some((v) => v.id === pageIndex + 1 && v.percent === most);
        };
        /**
         * Spec 7.7 L35: the stored paragraph on this page's text layer — the page's items as the worker read them (normalized) against the
         * ones the layer was made from; false where they do not match (the caller outlines the page instead).
         */
        const markParagraph = async (pageIndex: number, paragraph: { from: number; to: number; head: string }): Promise<ParagraphMark> => {
          unpara();
          const turn = ++markTurn;
          const stale = () => cancelled || turn !== markTurn;
          try {
            const [loaded, page] = await Promise.all([pageTextOf(doc, pageIndex), doc.getPage(pageIndex + 1)]);
            const normalized = await normalizedRuns(page);
            if (stale()) return 'superseded';
            const range = mapParagraph({ normalized, layer: loaded.runs, from: paragraph.from, to: paragraph.to, head: paragraph.head });
            if (range === null) return 'unmapped';
            // The page is drawn and its text layer laid out: a jump to a page far away takes a few frames.
            const deadline = performance.now() + 5000;
            for (;;) {
              const view = viewer.getPageView(pageIndex) as PageView | undefined;
              const layer = view?.textLayer?.div;
              if (view && layer && view.renderingState === 3 && layer.querySelector('.endOfContent')) break;
              if (stale()) return 'superseded';
              if (performance.now() > deadline) return 'unmapped';
              await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
            }
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
            if (stale()) return 'superseded';
            const view = viewer.getPageView(pageIndex) as PageView;
            const model = layerModel(view, loaded);
            // The paragraph whole in view when it fits (a paragraph that goes on at the top of the next column has both halves shown), else
            // its first line a third of the way down the stage — only while the reader still shows its page. A mark whose text came after the
            // reader scrolled off that page by hand is drawn where it is and pulls nothing back (CI 48017954783). A resize keeps the page.
            if (showsPage(pageIndex)) {
              const lines = textRects(view.textLayer!.div, rangeOf(model, range.start, range.end));
              container.scrollTop += paragraphScroll(lines, container.getBoundingClientRect());
            }
            if (stale()) return 'superseded';
            paragraphMark = drawParagraph(view, model, range);
            return 'drawn';
          } catch {
            return 'unmapped';
          }
        };
        const handle: PdfViewHandle = {
          markParagraph,
          place,
          goToPage: (n) => place({ pageNumber: n }),
          jumpToPage: (n) => {
            if (!Number.isInteger(n) || n < 1 || n > viewer.pagesCount) return;
            // The page already shown is no jump: back would only lead to where the reader is.
            if (n !== viewer.currentPageNumber) {
              leaveLink();
              recordHere();
            }
            place({ pageNumber: n });
          },
          flashPage: (pageIndex) => {
            unflash();
            unpara();
            // A paragraph press still on its way is over: the page outline is the last word.
            markTurn += 1;
            const div = viewer.getPageView(pageIndex)?.div;
            if (!div) return;
            div.classList.add('cite-page');
            flashed = { div, timer: setTimeout(unflash, CITE_FLASH_MS) };
          },
          flashAnnotation: (ids) => flashAnnotation(ids),
          goToAnnotation: (id, group) => goToAnnotation(id, group),
          flashRegion: (pageIndex, quad: Quad) => {
            unring();
            const view = viewer.getPageView(pageIndex) as { div?: HTMLElement; viewport?: MarkViewport } | undefined;
            if (!view?.div || !view.viewport) return;
            ringed = { off: drawRegionRing(view.div, quad, view.viewport), timer: setTimeout(unring, CITE_FLASH_MS) };
          },
          historyBack: () => step('back'),
          historyForward: () => step('forward'),
          // A spread turns two pages at a time, to the first page of the next one.
          next: () => stepPage('next'),
          previous: () => stepPage('previous'),
          setScroll: (mode) => setModes(mode, mode === 'horizontal' ? 'none' : spreadNow()),
          setSpread: (mode) => {
            if (scrollNow() !== 'horizontal') setModes(scrollNow(), mode);
          },
          setZoom: (z) => {
            if (typeof z === 'number') viewer.currentScale = z;
            else fitTo(z);
          },
          restore: (saved, pageIndex, at = 'saved') => {
            const zoom = saved?.zoom ?? 'auto';
            // The modes come first: the zoom is fitted to the layout and the place is a place of that layout.
            const scroll = saved?.scroll ?? 'vertical';
            viewer.spreadMode = SPREAD_OF[scroll === 'horizontal' ? 'none' : (saved?.spread ?? 'none')];
            viewer.scrollMode = SCROLL_OF[scroll];
            markScroll();
            // In the store before the viewer reports, so the saver's first baseline carries the modes.
            store.setPdf({ scroll: scrollNow(), spread: spreadNow() });
            viewer.pagesRotation = saved?.rotation ?? 0;
            if (typeof zoom === 'number') viewer.currentScale = zoom;
            // The fit follows the current page, which is page 1 until the scroll below (R-21: a mixed-size document is fitted to the page in view, as pdf.js does).
            else fitTo(zoom);
            // Not a link: a place at the top or left edge of a page gets the room the mockup draws there (placement.ts), and one inside
            // the margin, which a saved place can be, comes back exactly. A page asked for lands as place() lands it; the saved
            // point belongs to another page.
            if (at === 'page') jump({ pageNumber: pageIndex + 1 }, false, false);
            else jump({ pageNumber: pageIndex + 1, destArray: [null, { name: 'XYZ' }, saved?.left ?? 0, saved?.top ?? null, null] }, false, false);
            // Reports the place the viewer is at now, so the saver starts from it and saves only what the reader changes.
            viewer.update();
            store.setPdf({ placed: true, pageNumber: pageIndex + 1, scale: viewer.currentScale, zoom, rotation: viewer.pagesRotation as Rotation, scroll: scrollNow(), spread: spreadNow() });
          },
          zoomIn: () => {
            viewer.currentScale = nextZoom(viewer.currentScale, 1);
          },
          zoomOut: () => {
            viewer.currentScale = nextZoom(viewer.currentScale, -1);
          },
          rotate: (delta) => {
            // The place in view before the pages change shape: rotationchanging puts the reader back on it.
            turningFrom = placeInPage();
            viewer.pagesRotation = (viewer.pagesRotation + delta + 360) % 360;
          },
          document: () => doc,
          viewer: () => viewer,
          eventBus: () => eventBus,
          linkService: () => linkService,
        };
        let pagesInitialised = false;
        eventBus.on('pagesinit', () => {
          pagesInitialised = true;
          fitTo('auto'); // page 1 is the current page here (R-21)
          store.setPdf({ ready: true, pagesCount: viewer.pagesCount, pageNumber: viewer.currentPageNumber, scale: viewer.currentScale, zoom: 'auto', rotation: viewer.pagesRotation as Rotation });
        });
        // Every page's size is known now: a mixed-size document is fitted once to its widest page (a fit before this had the page in view).
        eventBus.on('pagesloaded', () => {
          pagesLoaded = true;
          const zoom = scope.reader.getState().pdf?.zoom;
          if (zoom === 'auto' || zoom === 'page-width') {
            fitTo(zoom);
            viewer.update();
          }
          store.setPdf({ sized: true });
        });
        // pdf.js focuses a link's target page once its text is drawn, and the browser scrolls the page's top to the stage's edge to do
        // it, which takes back the room the jump left above the page. The room is put back (once, and only when the page sits flush).
        eventBus.on('textlayerrendered', (e: { pageNumber: number }) => {
          const kept = jumped;
          if (!kept || kept.pageNumber !== e.pageNumber) return;
          jumped = null;
          const div = viewer.getPageView(e.pageNumber - 1)?.div;
          if (!div || Math.abs(container.scrollTop - (div.offsetTop + div.clientTop)) > 1 || kept.scrollTop === container.scrollTop) return;
          container.scrollTop = kept.scrollTop;
          container.scrollLeft = kept.scrollLeft;
        });
        // pdf.js FindState: FOUND 0, NOT_FOUND 1, WRAPPED 2, PENDING 3.
        const reportFind = (e: { state?: number; matchesCount: { current: number; total: number } }) => {
          const { query } = scope.find.getState();
          const status = query.trim() === '' ? 'idle' : e.state === 1 ? 'notFound' : e.state === 2 ? 'wrapped' : 'found';
          scope.find.getState().report(status, e.matchesCount.total > 0 ? e.matchesCount : null);
        };
        eventBus.on('updatefindcontrolstate', reportFind);
        eventBus.on('updatefindmatchescount', (e: { matchesCount: { current: number; total: number } }) => {
          // The running count of a search still going keeps the status the control state gave.
          scope.find.getState().report(scope.find.getState().status === 'idle' ? 'found' : scope.find.getState().status, e.matchesCount.total > 0 ? e.matchesCount : null);
        });
        eventBus.on('pagechanging', (e: { pageNumber: number }) => store.setPdf({ pageNumber: e.pageNumber }));
        eventBus.on('scalechanging', (e: { scale: number; presetValue?: string }) => store.setPdf({ scale: e.scale, zoom: fitting ?? zoomOf(e.presetValue, e.scale) }));
        eventBus.on('rotationchanging', (e: { pagesRotation: number; pageNumber: number }) => {
          store.setPdf({ rotation: e.pagesRotation as Rotation });
          const from = turningFrom;
          turningFrom = null;
          if (!restoredRef.current) return;
          // A fit mode is sized for the turned page; the scroll position stays in pixels, which names another page once the pages change height.
          const zoom = scope.reader.getState().pdf?.zoom;
          if (isFitMode(zoom)) fitTo(zoom);
          // A sideways flow keeps the page, not a share of its height: the page is put back flush with its room.
          if (scrollNow() === 'horizontal') {
            jump({ pageNumber: from?.pageNumber ?? e.pageNumber }, false, false);
            viewer.update();
            return;
          }
          const div = viewer.getPageView((from?.pageNumber ?? e.pageNumber) - 1)?.div;
          if (!div) return;
          container.scrollTop = div.offsetTop + div.clientTop + (from?.share ?? 0) * div.clientHeight + (from?.above ?? 0);
          viewer.update();
        });
        eventBus.on('pagerendered', (e: { pageNumber: number; source: { div: HTMLElement }; error?: unknown }) => {
          if (e.error) {
            console.warn(`[pdf] open/render failed: ${(e.error as Error)?.name ?? 'Error'}`);
            if (!redrawn.has(e.pageNumber)) {
              // Once more: the page is reset and the viewer draws it again while it is in view (or when it comes into view).
              redrawn.add(e.pageNumber);
              requestAnimationFrame(() => {
                if (cancelled) return;
                viewer.getPageView(e.pageNumber - 1)?.reset();
                viewer.update();
              });
              return;
            }
            // A page that cannot be drawn ends the region mode with nothing attached (spec 4.2).
            store.setRegionMode(false);
            let host = failed.get(e.pageNumber);
            if (!host) {
              host = document.createElement('div');
              host.className = 'pdf-page-error-host';
              failed.set(e.pageNumber, host);
            }
            if (!host.isConnected) e.source.div.append(host);
            setPageDivs(new Map(failed));
            return;
          }
          redrawn.delete(e.pageNumber);
          if (failed.delete(e.pageNumber)) setPageDivs(new Map(failed));
          doneOnce.add(e.pageNumber);
          setRendered(doneOnce.size);
          // A page drawn again (a zoom, a turn, a page that came back into view) gets the attached passage's mark again.
          markPage(e.pageNumber - 1);
        });
        // A redraw that is not a CSS zoom resets the page (its layers but the canvas and the text go) before it draws: the mark is put
        // back as the draw begins, so it does not drop out for the length of the render.
        eventBus.on('pagerender', (e: { pageNumber: number }) => markPage(e.pageNumber - 1));
        /** The spans of the basket of the session this tab shows that are on page `pageIndex` of this revision (spec 3.3). */
        const basketKey = () => basketKeyOf(scope.tutor.getState().conversationId, scope.id);
        const spansHere = (pageIndex: number) => spansOnPage(basketStore.getState().baskets[basketKey()] ?? [], scope.id, revisionId, pageIndex);
        const regionsOf = (pageIndex: number) => regionsOnPage(basketStore.getState().baskets[basketKey()] ?? [], scope.id, revisionId, pageIndex);
        type AnnotatedView = { div?: HTMLElement; viewport?: MarkViewport & { clone(o: { scale: number }): MarkViewport; convertToPdfPoint(x: number, y: number): number[] }; renderingState?: number; pdfPage?: { rotate: number; view?: number[] } };
        /** The annotations the store holds for this item that stand on page `pageIndex`, in the order they were made. */
        const recordsOn = (it: { records: ReadonlyMap<string, AnnotationRecord>; byPage: ReadonlyMap<number, string[]> } | undefined, pageIndex: number): AnnotationRecord[] =>
          (it?.byPage.get(pageIndex) ?? []).flatMap((id) => {
            const r = it?.records.get(id);
            return r ? [r] : [];
          });
        /** The annotation ringed for a moment (an undo's), and the timer that takes its ring off. */
        let flashIds: ReadonlySet<string> = new Set();
        let flashTimer: ReturnType<typeof setTimeout> | null = null;
        const NONE: ReadonlySet<string> = new Set();
        /** The stroke the layer leaves out because the pen's live canvas is drawing it (spec 6.3), and the ones the eraser has passed over, which it draws faded and dashed until the lift (spec 6.4, mockup ② `going`). */
        let eraserGoing: ReadonlySet<string> = NONE;
        let penHidden: string | null = null;
        const groupSet = (g: readonly string[] | null): ReadonlySet<string> | undefined => (g === null ? undefined : new Set(g));
        const hiddenNow = (): ReadonlySet<string> => (penHidden === null ? NONE : new Set([penHidden]));
        /**
         * Spec 13.7: what a note on a page alone (an accepted tutor proposal) is placed by — the page's items as the layer and the worker read them, its box and its
         * own /Rotate —, read once per page, the first time such a note is drawn on it (null while it is being read). A page whose text cannot be read (its page or
         * its text refused) places its notes at the corner. The point is found once the text is in and the page is drawn again then: the mark stands where it
         * stays, never moved after.
         */
        const noteGrounds = new Map<number, NoteGround | null>();
        /** The one read of each page's ground, which the layer and a jump to a note on it share. */
        const groundReads = new Map<number, Promise<NoteGround>>();
        const readNoteGround = (pageIndex: number, page: { view?: number[]; rotate: number }): Promise<NoteGround> => {
          const known = groundReads.get(pageIndex);
          if (known !== undefined) return known;
          const read = noteGround({
            view: page.view ?? [],
            rotate: page.rotate,
            text: async () => {
              const proxy = await doc.getPage(pageIndex + 1);
              const [loaded, normalized] = await Promise.all([pageTextOf(doc, pageIndex), normalizedRuns(proxy)]);
              return { normalized, runs: loaded.runs, items: loaded.items };
            },
          });
          groundReads.set(pageIndex, read);
          return read;
        };
        /** The points of the page's notes on a page alone, by id, found once for each (the paragraph is the note's own: an edit of its text keeps it); undefined until the page's text is in. */
        const notePoints = new Map<string, { para: NoteBody['para']; at: readonly [number, number] }>();
        const pagePointsOf = (pageIndex: number, records: readonly AnnotationRecord[], page: AnnotatedView['pdfPage']): ReadonlyMap<string, readonly [number, number]> | undefined => {
          const notes = records.filter((r) => r.type === 'note' && r.anchor.kind === 'pdf' && r.anchor.precision === 'page');
          if (notes.length === 0 || page === undefined) return undefined;
          if (!noteGrounds.has(pageIndex)) {
            noteGrounds.set(pageIndex, null);
            void readNoteGround(pageIndex, page).then((ground) => {
              if (cancelled) return;
              noteGrounds.set(pageIndex, ground);
              redrawAnnotationsOn(pageIndex);
            });
          }
          const ground = noteGrounds.get(pageIndex);
          if (!ground) return undefined;
          return new Map(notes.map((r) => [r.id, notePointOn(r, ground)] as const));
        };
        /** A page note's point on its page's ground, found once and kept while its paragraph is the same (the mark and a jump to it agree). */
        const notePointOn = (r: AnnotationRecord, ground: NoteGround): readonly [number, number] => {
          const para = (r.body as NoteBody).para;
          const known = notePoints.get(r.id);
          if (known !== undefined && known.para === para) return known.at;
          const at = pageNotePoint({ para, text: ground.text, view: ground.view, pageRotate: ground.rotate });
          notePoints.set(r.id, { para, at });
          return at;
        };
        /** Where a note on a page alone stands (spec 13.7), its page's ground read first if no mark on that page needed it yet. */
        const pageNotePointOf = async (r: AnnotationRecord, pageIndex: number): Promise<readonly [number, number]> =>
          notePointOn(r, noteGrounds.get(pageIndex) ?? (await readNoteGround(pageIndex, await doc.getPage(pageIndex + 1))));
        /** The page's annotations in its three layers, for the page at scale 1 in its present rotation (spec 4.1). */
        const drawAnnotations = (pageIndex: number, view: AnnotatedView) => {
          if (!view.div || !view.viewport) return;
          const records = recordsOn(annotationsStore.getState().items[scope.id], pageIndex);
          // A point note not yet saved (N14) is drawn from the tab, after the saved ones.
          const draft = scope.annotate.getState().draft;
          if (draft?.anchor.kind === 'pdf' && draft.anchor.pageIndex === pageIndex && !records.some((r) => r.id === draft.id)) records.push(draft);
          drawPageAnnotations(view.div, records, view.viewport.clone({ scale: 1 }), {
            pageColor: pageColorRef.current,
            selected: scope.annotate.getState().selected,
            group: groupSet(scope.annotate.getState().group),
            flash: flashIds,
            hidden: hiddenNow(),
            going: eraserGoing,
            scale: view.viewport.scale,
            pageRotate: view.pdfPage?.rotate ?? 0,
            pagePoints: pagePointsOf(pageIndex, records, view.pdfPage),
          });
        };
        /** The page's marks, one for each span of the basket on it, drawn for its viewport now, or taken off a page none is on; and its annotations. */
        const markPage = (pageIndex: number) => {
          const view = viewer.getPageView(pageIndex) as AnnotatedView | undefined;
          if (!view?.div || !view.viewport) return;
          drawAttached(view.div, null, view.viewport);
          for (const sel of spansHere(pageIndex)) drawAttached(view.div, sel.anchor, view.viewport, sel.margin);
          drawRegions(view.div, regionsOf(pageIndex), view.viewport);
          drawAnnotations(pageIndex, view);
        };
        /** A page already drawn (a page not drawn yet gets its annotations with pagerender). */
        const redrawAnnotationsOn = (pageIndex: number) => {
          const view = viewer.getPageView(pageIndex) as AnnotatedView | undefined;
          if (view?.div && view.viewport && view.renderingState !== 0) drawAnnotations(pageIndex, view);
        };
        const redrawAllAnnotations = () => {
          for (let i = 0; i < viewer.pagesCount; i++) redrawAnnotationsOn(i);
        };
        redrawAnnotations.current = redrawAllAnnotations;
        // A page's layers are built again only when its own annotations changed (each one compared by identity: an edit makes a new record).
        const stopAnnotations = annotationsStore.subscribe((now, before) => {
          const [a, b] = [now.items[scope.id], before.items[scope.id]];
          if (a === b || (a?.records === b?.records && a?.byPage === b?.byPage)) return;
          const pages = new Set([...(a?.byPage.keys() ?? []), ...(b?.byPage.keys() ?? [])]);
          for (const page of pages) {
            const [x, y] = [recordsOn(a, page), recordsOn(b, page)];
            if (x.length !== y.length || x.some((r, i) => r !== y[i])) redrawAnnotationsOn(page);
          }
        });
        // The ring of the selected annotation follows the tab's selection.
        const stopSelection = scope.annotate.subscribe((now, before) => {
          if (now.draft !== before.draft) {
            for (const d of [now.draft, before.draft]) if (d?.anchor.kind === 'pdf') redrawAnnotationsOn(d.anchor.pageIndex);
          }
          if (now.selected === before.selected && now.group === before.group) return;
          const it = annotationsStore.getState().items[scope.id];
          for (const id of [now.selected, before.selected, ...(now.group ?? []), ...(before.group ?? [])]) {
            const page = id === null ? undefined : (it?.records.get(id) ?? (now.draft?.id === id ? now.draft : before.draft?.id === id ? before.draft : undefined));
            if (page?.anchor.kind === 'pdf') redrawAnnotationsOn(page.anchor.pageIndex);
          }
        });
        /** The pages that have an annotation of `ids` on them (drawn again when a ring goes on or off them). */
        const pagesOf = (ids: Iterable<string>): Set<number> => {
          const pages = new Set<number>();
          for (const id of ids) {
            const rec = annotationsStore.getState().items[scope.id]?.records.get(id);
            if (rec?.anchor.kind === 'pdf') pages.add((rec.anchor as { pageIndex: number }).pageIndex);
          }
          return pages;
        };
        const unflashAnnotation = () => {
          if (flashTimer !== null) clearTimeout(flashTimer);
          flashTimer = null;
          const was = flashIds;
          flashIds = NONE;
          for (const page of pagesOf(was)) redrawAnnotationsOn(page);
        };
        const flashAnnotation = (ids: string | readonly string[]) => {
          unflashAnnotation();
          const list = typeof ids === 'string' ? [ids] : ids;
          const pages = pagesOf(list);
          if (pages.size === 0) return;
          flashIds = new Set(list);
          for (const page of pages) redrawAnnotationsOn(page);
          flashTimer = setTimeout(unflashAnnotation, CITE_FLASH_MS);
        };
        /**
         * The notes pane's press (spec 8.3): a jump to the annotation's page, then the stage scrolled so the annotation's top edge is a third of the way down,
         * its ring flashing and it selected with no pop-over. The layout is read again a frame later: a page that was far off may have changed the room above it.
         * That second scroll is left, as a paragraph's late mark is (markTurn), by a move of ours made before its frame: back 28 ms after a press came first
         * and the frame then scrolled the reader back to the annotation's page (CI 48694231272, notes-pane.spec.ts:310).
         */
        const goToAnnotation = (id: string, group?: readonly string[]) => {
          const rec = annotationsStore.getState().items[scope.id]?.records.get(id);
          const bounds = rec ? annotationBounds(rec) : null;
          if (!rec || !bounds) return;
          handle.jumpToPage(bounds.pageIndex + 1);
          const turn = markTurn;
          const scrollTo = (at: Exclude<AnnotationBounds, null>) => {
            const view = viewer.getPageView(at.pageIndex) as AnnotatedView | undefined;
            const div = view?.div;
            const viewport = view?.viewport;
            if (!div || !viewport) return;
            const box = div.getBoundingClientRect();
            if (box.height === 0 || viewport.height === 0) return;
            const stage = container.getBoundingClientRect();
            const top = edgeTop(at, viewport, box);
            container.scrollTop += stageDelta(top, stage);
            // The pages side by side: a mark out of the stage sideways comes to its middle (a page anchor has no side to bring).
            if (!('page' in at)) {
              const xs = [at.x0, at.x1].flatMap((x) => [at.y0, at.y1].map((y) => viewport.convertToViewportPoint(x, y)[0]!));
              const left = box.left + (Math.min(...xs) * box.width) / viewport.width;
              const right = box.left + (Math.max(...xs) * box.width) / viewport.width;
              if (left < stage.left || right > stage.right) container.scrollLeft += (left + right) / 2 - (stage.left + stage.right) / 2;
            }
            scrolled = { top: container.scrollTop, left: container.scrollLeft };
          };
          // A note on a page alone stands where its paragraph begins, or at the page's corner (spec 13.7): that point, not the page's top, is what
          // comes a third of the way down — at a high zoom a paragraph low on the page is off the stage from its page's top. Its point is the mark's
          // own (found once, from its page's text); a page whose text is still being read is shown from its top until the point is known. The
          // frame's second scroll goes to whichever is known by then.
          const pointAt = (p: readonly [number, number]) => ({ pageIndex: bounds.pageIndex, x0: p[0], y0: p[1], x1: p[0], y1: p[1] });
          const pageNote = 'page' in bounds && rec.type === 'note';
          const known = pageNote ? notePoints.get(rec.id) : undefined;
          let target: Exclude<AnnotationBounds, null> = known !== undefined && known.para === (rec.body as NoteBody).para ? pointAt(known.at) : bounds;
          const settle = () => {
            scrollTo(target);
            requestAnimationFrame(() => {
              if (!cancelled && turn === markTurn) scrollTo(target);
            });
          };
          settle();
          if (pageNote && 'page' in target) {
            // A page that cannot be read leaves the jump at the page's top, where it already is.
            pageNotePointOf(rec, bounds.pageIndex).then(
              (p) => {
                if (cancelled || turn !== markTurn) return;
                target = pointAt(p);
                settle();
              },
              () => undefined,
            );
          }
          scope.annotate.getState().patch({ selected: id, group: group !== undefined && group.length > 1 ? group : null, popover: null, popoverFocus: false });
          flashAnnotation(group ?? id);
        };
        // A press with the select tool on an annotation selects it (spec 4.3): the page's own pointerup, left button, little travel, no text selected;
        // a link takes its press first. The text layer is above the annotations, so they never get the event themselves.
        let pressed: { x: number; y: number } | null = null;
        const onPressDown = (e: PointerEvent) => {
          pressed = e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
        };
        /**
         * The annotation under a point of a page (spec 4.3): the first the hit test finds — a mark, a stroke, an underline, a highlight —, null when
         * there is none there, undefined when the point is not for the marks (no page, a link). The press and the right-click both ask.
         */
        /** The page a press fell on, with the point in that page's PDF points: measured in the page's own box, which is a few pixels off the viewport's size where the page is rounded. */
        const pagePoint = (target: Element | null, clientX: number, clientY: number) => {
          const pageDiv = target?.closest<HTMLElement>('.page[data-page-number]');
          if (!pageDiv) return null;
          const pageIndex = Number(pageDiv.dataset['pageNumber']) - 1;
          const view = viewer.getPageView(pageIndex) as AnnotatedView | undefined;
          const box = pageDiv.getBoundingClientRect();
          if (!view?.viewport || box.width === 0 || box.height === 0) return null;
          const [x, y] = view.viewport.convertToPdfPoint(((clientX - box.left) * view.viewport.width) / box.width, ((clientY - box.top) * view.viewport.height) / box.height) as [number, number];
          return { pageDiv, pageIndex, view: view as AnnotatedView & { viewport: NonNullable<AnnotatedView['viewport']> }, x, y };
        };
        const annotationAt = (target: Element | null, clientX: number, clientY: number): string | null | undefined => {
          if (target?.closest('a, .annotationLayer section')) return undefined;
          const at = pagePoint(target, clientX, clientY);
          const it = annotationsStore.getState().items[scope.id];
          if (!at || !it) return undefined;
          const { pageDiv, pageIndex, view, x, y } = at;
          const onMark = (id: string): boolean => {
            for (const el of pageDiv.querySelectorAll(`[data-annot-mark="${CSS.escape(id)}"]`)) {
              const r = el.getBoundingClientRect();
              if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) return true;
            }
            return false;
          };
          return hitAnnotation(recordsOn(it, pageIndex), { x, y }, 6 / view.viewport.scale, onMark);
        };
        const onPressUp = (e: PointerEvent) => {
          const down = pressed;
          pressed = null;
          if (!down || e.button !== 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 4) return;
          const tool = scope.annotate.getState().tool;
          if ((tool !== 'select' && tool !== 'note') || scope.reader.getState().regionMode) return;
          if (!window.getSelection()?.isCollapsed) return;
          const hit = annotationAt(e.target as Element | null, e.clientX, e.clientY);
          if (hit === undefined) return;
          const found = hit === null ? undefined : annotationsStore.getState().items[scope.id]?.records.get(hit);
          if (tool === 'note') {
            // A note's own mark is opened to be edited; anywhere else a press starts a new note (the tool stays for the next one).
            if (found?.type === 'note') openPopover(scope.annotate, found.id);
            else {
              const at = pagePoint(e.target as Element | null, e.clientX, e.clientY);
              if (at) startNote(scope, { revisionId, pageIndex: at.pageIndex, x: at.x, y: at.y });
            }
            return;
          }
          // The select tool: a mark under the press is chosen and its pop-over opens; a press on nothing lets go of both (spec 4.3, 6.5).
          if (hit !== null) openPopover(scope.annotate, hit);
          else if (scope.annotate.getState().selected !== null) scope.annotate.getState().patch({ selected: null });
          if (hit === null) closePopover(scope.annotate);
        };
        // The native menus (spec 5.5). The press is judged against the selection as it stood when it went down (recorded on pointerdown).
        //  - A press inside that selection, or none recorded (the menu key): the selection menu.
        //  - Else a mark under the pointer, under any tool (the right button never draws): a selection elsewhere is let go and the annotation menu opens.
        //  - Else, on the Mac, a word under the pointer: the stage takes it, as the Mac does, and the selection menu is for it. Chromium selects the
        //    Mac's word only in this event's default action, after this listener (contextWord.ts), so the stage takes it here and prevents that default.
        //  - Else nothing: the page's own menu.
        let ctxPress: { inside: boolean } | null = null;
        const liveRange = (): Range | null => {
          const live = window.getSelection();
          const r = live && live.rangeCount > 0 && !live.isCollapsed ? live.getRangeAt(0) : null;
          return r !== null && (r.startContainer instanceof Element ? r.startContainer : r.startContainer.parentElement)?.closest('.pdfViewer .textLayer') ? r : null;
        };
        const onContextPress = (e: PointerEvent) => {
          if (!isContextPress(e, currentPlatform())) return;
          const before = liveRange();
          const inside = before !== null && [...before.getClientRects()].some((r) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom);
          ctxPress = { inside };
        };
        const onContextMenu = (e: MouseEvent) => {
          const press = ctxPress;
          ctxPress = null;
          if (scope.reader.getState().regionMode) return;
          const target = e.target as Element | null;
          if (!target?.closest('.page[data-page-number]') || target.closest('a')) return;
          const asked = (input: ShowContextMenuInput) =>
            unwrap(api().ui.showContextMenu(input)).then(
              (picked) => {
                if (picked) runPicked(picked, envRef.current, {});
              },
              (err: unknown) => showToast({ kind: 'error', title: t.toast.actionFailed, body: (err as Error).message, testId: 'action-error' }),
            );
          const now = liveRange();
          if (now !== null && (press === null || press.inside)) {
            e.preventDefault();
            void asked({ kind: 'pdfSelection', x: e.clientX, y: e.clientY });
            return;
          }
          const hit = annotationAt(target, e.clientX, e.clientY);
          const rec = hit == null ? undefined : annotationsStore.getState().items[scope.id]?.records.get(hit);
          if (rec) {
            e.preventDefault();
            if (now !== null) releaseSelection(scope); // the press chose the mark, not the selection elsewhere
            if (scope.annotate.getState().selected !== rec.id) scope.annotate.getState().patch({ selected: rec.id });
            void asked({ kind: 'annotation', annotationId: rec.id, color: rec.color, type: rec.type, x: e.clientX, y: e.clientY });
            return;
          }
          const word = press !== null && currentPlatform() === 'darwin' ? wordUnder(e.clientX, e.clientY) : null;
          if (word !== null) {
            e.preventDefault();
            const live = window.getSelection()!;
            live.removeAllRanges();
            live.addRange(word);
            void asked({ kind: 'pdfSelection', x: e.clientX, y: e.clientY });
          }
        };
        // The pen and the eraser (spec 6.3, 6.4). Both start on the primary button only, with the tool in force, outside region mode and outside the trash.
        const drawsWith = (e: PointerEvent, tool: 'pen' | 'eraser'): boolean =>
          scope.annotate.getState().tool === tool && !scope.reader.getState().regionMode && scope.reader.getState().noPages.host !== 'trashed' && !isContextPress(e, currentPlatform())
          && annotationsStore.getState().items[scope.id]?.loaded === true;
        /** Another set of hidden strokes: the pages of those that were and are hidden are drawn again. */
        const rehide = (ids: Iterable<string>) => {
          const it = annotationsStore.getState().items[scope.id];
          const pages = new Set<number>();
          for (const id of ids) {
            const a = (it?.records.get(id) ?? it?.stash.get(id))?.anchor;
            if (a?.kind === 'pdf') pages.add((a as { pageIndex: number }).pageIndex);
          }
          for (const page of pages) redrawAnnotationsOn(page);
        };
        const inkColor = (color: number): string => {
          const probe = document.createElement('span');
          probe.style.color = `var(--annot-${color}-ink-${pageColorRef.current})`;
          viewerEl.append(probe);
          const css = getComputedStyle(probe).color;
          probe.remove();
          return css;
        };
        const stopPens: Array<() => void> = [];
        eventBus.on('pagesinit', () => {
          for (let i = 0; i < viewer.pagesCount; i++) {
            const view = viewer.getPageView(i) as AnnotatedView | undefined;
            if (!view?.div) continue;
            const pageIndex = i;
            stopPens.push(
              attachPen(view.div, {
                itemId: scope.id,
                revisionId,
                pageIndex,
                viewport: () => (viewer.getPageView(pageIndex) as unknown as { viewport: { clone(o: { scale: number }): ReturnType<PenDeps['viewport']> } }).viewport.clone({ scale: 1 }),
                settings: () => ({ color: drawColorNow(), size: inkSizeNow() }),
                active: (e) => drawsWith(e, 'pen'),
                hide: (id) => {
                  const before = penHidden;
                  penHidden = id;
                  if (before !== id) redrawAnnotationsOn(pageIndex);
                },
                full: (points) => {
                  const it = annotationsStore.getState().items[scope.id];
                  if (!it) return null;
                  if (it.records.size >= ANNOTATION_LIMITS.perItem) return 'items';
                  let sum = points;
                  for (const r of it.records.values()) if (r.type === 'ink') sum += r.body.points.length / 2;
                  return sum > ANNOTATION_LIMITS.inkPointsPerItem ? 'pen' : null;
                },
                refuse: (why) => showToast(why === 'pen' ? { kind: 'info', title: t.toast.annotationPenLimit, testId: 'annotation-pen-limit' } : { kind: 'info', title: t.toast.annotationsLimit, testId: 'annotation-notice-limit' }),
                color: inkColor,
              }),
            );
          }
        });
        const host: HTMLElement = viewerEl;
        let erasing: { pointerId: number; session: EraserSession; over: boolean } | null = null;
        /** esc, or a tool put down, in the middle of a drag: what the eraser has passed over comes back, and the lift deletes nothing. */
        const cancelErase = () => {
          if (!erasing || erasing.over) return;
          erasing.over = true;
          erasing.session.cancel();
        };
        const onEraseKey = (e: KeyboardEvent) => {
          if (e.key === 'Escape') cancelErase();
        };
        window.addEventListener('keydown', onEraseKey, true);
        const stopEraseTool = scope.annotate.subscribe((now) => {
          if (now.tool !== 'eraser') cancelErase();
        });
        const eraserDeps = {
          records: (pageIndex: number) => recordsOn(annotationsStore.getState().items[scope.id], pageIndex),
          tolPt: (pageIndex: number) => 6 / ((viewer.getPageView(pageIndex) as AnnotatedView | undefined)?.viewport?.scale ?? 1),
          hide: (ids: ReadonlySet<string>) => {
            const before = eraserGoing;
            eraserGoing = ids.size === 0 ? NONE : ids;
            rehide([...before, ...ids]);
          },
          erase: (ids: string[]) => {
            annotationsStore.getState().act(scope.id, deletesOf(ids), { when: 'now', undo: true });
            const tab = scope.annotate.getState();
            if (tab.selected !== null && ids.includes(tab.selected)) tab.patch({ selected: null, popover: null, popoverFocus: false });
          },
        };
        const onEraseDown = (e: PointerEvent) => {
          if (erasing || !drawsWith(e, 'eraser')) return;
          const at = pagePoint(e.target as Element | null, e.clientX, e.clientY);
          if (!at) return;
          const session = createEraserSession(eraserDeps);
          erasing = { pointerId: e.pointerId, session, over: false };
          try {
            host.setPointerCapture(e.pointerId);
          } catch {
            // A pointer that is gone cannot be captured; the press alone erases.
          }
          host.addEventListener('pointermove', onEraseMove);
          host.addEventListener('pointerup', onEraseUp);
          host.addEventListener('pointercancel', onEraseUp);
          session.point(at.pageIndex, at.x, at.y);
        };
        function onEraseMove(e: PointerEvent) {
          if (!erasing || erasing.over || e.pointerId !== erasing.pointerId) return;
          const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
          for (const ev of events.length > 0 ? events : [e]) {
            const at = pagePoint(document.elementFromPoint(ev.clientX, ev.clientY), ev.clientX, ev.clientY);
            if (at) erasing.session.point(at.pageIndex, at.x, at.y);
          }
        }
        function onEraseUp(e: PointerEvent) {
          if (!erasing || e.pointerId !== erasing.pointerId) return;
          const { session, over } = erasing;
          erasing = null;
          host.removeEventListener('pointermove', onEraseMove);
          host.removeEventListener('pointerup', onEraseUp);
          host.removeEventListener('pointercancel', onEraseUp);
          try {
            host.releasePointerCapture(e.pointerId);
          } catch {
            // Already released.
          }
          if (over) return;
          if (e.type === 'pointercancel') session.cancel();
          else session.end();
        }
        viewerEl.addEventListener('pointerdown', onEraseDown);
        viewerEl.addEventListener('pointerdown', onPressDown);
        viewerEl.addEventListener('pointerup', onPressUp);
        viewerEl.addEventListener('pointerdown', onContextPress);
        viewerEl.addEventListener('contextmenu', onContextMenu);
        // A span of another revision cannot go with a question about this one.
        const inBasket = basketStore.getState().baskets[basketKey()] ?? [];
        for (const p of inBasket) {
          const stale = p.kind === 'text' ? p.sel.anchor.revisionId !== revisionId : p.kind === 'region' ? p.region.anchor.revisionId !== revisionId : false;
          if (stale && p.itemId === scope.id) basketStore.getState().remove(basketKey(), p.id);
        }
        let marked = new Set<number>();
        /** Another span in the basket, or none: the pages that had a mark and the pages that have one now are drawn again (a page not drawn yet gets it with pagerendered). */
        const remark = () => {
          const pages = new Set(
            (basketStore.getState().baskets[basketKey()] ?? []).flatMap((p) =>
              p.itemId !== scope.id ? [] : p.kind === 'text' && p.sel.anchor.revisionId === revisionId ? [p.sel.pageIndex] : p.kind === 'region' && p.region.anchor.revisionId === revisionId ? [p.region.anchor.pageIndex] : [],
            ),
          );
          for (const page of new Set([...marked, ...pages])) markPage(page);
          marked = pages;
        };
        store.setPdf({ ...INITIAL_PDF, pagesCount: doc.numPages });
        store.setHandle(handle);
        // E2E only: a viewer that fails to start, to show the notice that stands in for it.
        if (readWindowParams(window.location.search).e2e && window.__learnFaults?.start) {
          window.__learnFaults.start -= 1;
          throw new Error('injected start fault');
        }
        viewer.setDocument(doc);
        linkService.setDocument(doc);
        // pdf.js rejects its pages promise when the first page or the permissions cannot be read. Before pagesinit there is
        // nothing to show and the reader says so; later it is only logged, so a view that works is never replaced.
        viewer.pagesPromise?.catch((e: unknown) => {
          if (!pagesInitialised) fail(e);
          else if (!cancelled) console.warn(`[pdf] open/render failed: ${(e as Error)?.name ?? 'Error'}`);
        });
        // The pages are drawn at the display's pixel ratio: moving to another screen draws them again.
        const stopWatchingDisplay = watchDevicePixelRatio(() => viewer.refresh());
        // E2E only: the spike's selection and anchor hooks (the window's address carries e2e=1 only in an unpackaged test run).
        // Loaded on demand, so the product's bundle does not hold them.
        let removeProbe: ((() => void) & { claim(): void }) | null = null;
        let removeAnnotationProbe: ((() => void) & { claim(): void }) | null = null;
        if (readWindowParams(window.location.search).e2e) {
          void import('./drawFaults').then(({ default: installFaults }) => (cancelled ? undefined : installFaults(doc)));
          void import('./anchorProbe').then(({ default: installProbe }) => {
            if (!cancelled) removeProbe = installProbe({ doc, viewer, revisionId });
          });
          void import('./annotationProbe').then(({ default: installAnnotationProbe }) => {
            if (!cancelled) removeAnnotationProbe = installAnnotationProbe({ viewer });
          });
        }
        // A fit mode (auto, page width, whole page) follows the stage when it changes size (the item panel, the window, full screen);
        // a number stays. One fit per frame; assigning the preset again keeps the page and the place in it (pdf.js keeps its location).
        let fitFrame = 0;
        const refit = () => {
          fitFrame = 0;
          if (!shownRef.current) return;
          const zoom = scope.reader.getState().pdf?.zoom;
          if (!restoredRef.current || typeof zoom !== 'string') return;
          fitTo(zoom);
          viewer.update();
        };
        // The border box: the stage's own size. Its content box shrinks by the scroll bar, and a fit that changes the page's height
        // toggles the bar, which would fit again without end (final re-review N-1). A callback for the same size is skipped as well.
        let lastWidth = -1;
        let lastHeight = -1;
        const stageObserver = new ResizeObserver((entries) => {
          // Hidden, the stage is 0 by 0: that is neither a size to fit to nor one to remember (the size from before the hiding is what a
          // later callback is compared with, so a stage that comes back the same size does not fit again).
          if (!shownRef.current) return;
          const box = entries[entries.length - 1]?.borderBoxSize?.[0];
          if (box && box.inlineSize === lastWidth && box.blockSize === lastHeight) return;
          if (box) {
            lastWidth = box.inlineSize;
            lastHeight = box.blockSize;
          }
          if (!fitFrame) fitFrame = requestAnimationFrame(refit);
        });
        stageObserver.observe(container, { box: 'border-box' });
        const onScroll = () => {
          if (shownRef.current) scrolled = { top: container.scrollTop, left: container.scrollLeft };
        };
        container.addEventListener('scroll', onScroll);
        let wasHidden = false;
        onShown.current = (visible) => {
          if (!visible) {
            wasHidden = true;
            // The jump's target belongs to the stage as it was: text layers drawn again on showing must not pull the scroll to it.
            jumped = null;
            return;
          }
          if (!wasHidden) return;
          wasHidden = false;
          container.scrollTop = scrolled.top;
          container.scrollLeft = scrolled.left;
          removeProbe?.claim();
          removeAnnotationProbe?.claim();
          const mode = fitWhenShown;
          fitWhenShown = null;
          if (mode) fitTo(mode);
          // Once, for what the pages need to draw at this size; a stage that changed size is fitted by its observer in this frame.
          viewer.update();
        };
        const stopBasket = basketStore.subscribe((now, before) => {
          if (now.baskets[basketKey()] !== before.baskets[basketKey()]) remark();
        });
        // Another session in this tab shows another basket.
        const stopSession = scope.tutor.subscribe((now, before) => {
          if (now.conversationId !== before.conversationId) remark();
        });
        remark();
        teardown = () => {
          onShown.current = null;
          unflash();
          unring();
          unflashAnnotation();
          stopAnnotations();
          stopSelection();
          for (const stop of stopPens) stop();
          cancelErase();
          window.removeEventListener('keydown', onEraseKey, true);
          stopEraseTool();
          viewerEl.removeEventListener('pointerdown', onEraseDown);
          viewerEl.removeEventListener('pointermove', onEraseMove);
          viewerEl.removeEventListener('pointerup', onEraseUp);
          viewerEl.removeEventListener('pointercancel', onEraseUp);
          viewerEl.removeEventListener('pointerdown', onPressDown);
          viewerEl.removeEventListener('pointerup', onPressUp);
          viewerEl.removeEventListener('pointerdown', onContextPress);
          viewerEl.removeEventListener('contextmenu', onContextMenu);
          redrawAnnotations.current = null;
          container.removeEventListener('scroll', onScroll);
          // Before the viewer lets go of the document: a fit scheduled for the next frame would draw pages of a document that is going away.
          stageObserver.disconnect();
          cancelAnimationFrame(fitFrame);
          removeProbe?.();
          removeAnnotationProbe?.();
          stopWatchingDisplay();
          // A render the queue still has scheduled would draw a page whose document is going away ("pdfPage is not loaded").
          viewer.renderingQueue!.renderView = () => false;
          // This also detaches the find controller (pdf.js hands it null): its text extraction asks the document for pages.
          viewer.setDocument(null);
          lifetime.abort();
          scope.find.getState().reset();
          stopBasket();
          stopSession();
          dropOutline(scope);
          store.setHandle(null);
          store.setPdf(null);
        };
      })
      .catch((e: unknown) => {
        // A start that threw before the teardown exists leaves no handle behind: whoever reads the store sees no viewer.
        if (!teardown && !cancelled) {
          store.setHandle(null);
          store.setPdf(null);
        }
        fail(e);
      });
    return () => {
      cancelled = true;
      teardown?.();
    };
  }, [doc, revisionId]); // onFailed is a state setter of the reader

  return (
    <>
      {/* lang="": the document's text is in its own language, not the window's (Mac critique M1). pdf.js stretches each text-layer span to
          the width a canvas measures for it in the PDF's language — "" unless the PDF names one, which pdf.js then sets on the viewer — and
          the generic family it gives the span (sans-serif, serif) is resolved by the span's language. Under the window's lang="ko", macOS
          resolves it to its Korean font (Apple SD Gothic Neo, AppleMyungjo) while the canvas measured Helvetica or Times: every Latin line
          of the layer came out 4–5 % short of the text the canvas draws, and so did the marks and the selection drawn from it. */}
      <div ref={setScroller} className="pdf-scroll" data-testid="pdf-scroll" lang="" data-restored={restored ? '' : undefined}>
        <div
          ref={viewerRef}
          className="pdfViewer"
          data-testid="pdf-viewer"
          data-pages={pdf?.pagesCount ?? 0}
          data-page={pdf?.pageNumber ?? 1}
          data-scale={pdf?.scale ?? 1}
          data-zoom={String(pdf?.zoom ?? 'auto')}
          data-page-color={pageColor}
          data-rotation={pdf?.rotation ?? 0}
          data-scroll={pdf?.scroll ?? 'vertical'}
          data-spread={pdf?.spread ?? 'none'}
          data-rendered={rendered}
        />
      </div>
      {[...pageDivs].map(([n, host]) =>
        createPortal(
          // The notice is the app's words on the page: in the window's language, not the document's (the stage's lang="").
          <div className="pdf-page-error" role="status" data-testid="pdf-page-error" lang={document.documentElement.lang}>
            <Icon icon={FileX} size="lg" />
            <strong>{t.reader.pageErrorTitle}</strong>
            <span>{t.reader.pageErrorBody}</span>
          </div>,
          host,
          n,
        ),
      )}
    </>
  );
}
