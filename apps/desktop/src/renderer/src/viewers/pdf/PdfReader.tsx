import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, Search } from 'lucide-react';
import type { LibraryItem } from '@learn/domain';
import { annotationsStore, useItemAnnotations } from '../../annotations/annotationStore';
import { pressCardRow } from '../../annotations/CardRow';
import { saveSetting } from '../../data/saveSetting';
import { unfoldSidebar } from './readerActions';
import { annotationBounds } from './annotationFocus';
import { useCommands } from '../../commands/CommandProvider';
import { usePrefs } from '../../data/queries';
import { isEditing } from '../../commands/keymap';
import { commandById, commandLabel } from '@learn/domain';
import { InspectorToggle } from '../../inspector/InspectorToggle';
import { t } from '../../strings';
import { SelectionPopup, usePopupShown } from '../../translation/SelectionPopup';
import { TranslationStatus } from '../../translation/TranslationStatus';
import { dismissPopup, useSelectionText } from '../../translation/useSelectionText';
import { currentPlatform } from '../../ui/platform';
import { IconButton } from '../../ui/Button';
import { isComposingKey } from '../../ui/ime';
import { ratio, restorePageIndex } from '../positionSaver';
import { PdfErrorNotice } from '../ReaderNotices';
import { usePosition, type LatestPosition } from '../usePosition';
import { parsePage } from './parsePage';
import { PasswordPrompt } from './PasswordPrompt';
import { FindBar } from './FindBar';
import { dispatchFind } from './findControl';
import { useFind } from './findStore';
import { furthestPageSeen, type PageSpan } from './furthestPage';
import { PdfDocumentView } from './PdfDocumentView';
import { RegionTool } from './RegionTool';
import { keepsPendingJump, useReader, type PendingJump } from './readerStore';
import { canGoBack, canGoForward } from './history';
import { useAnnotate, useReaderScope, useReaderShown } from '../readerScope';
import { pageStepAction, SCREEN_STEP, stageKeyAction } from './stageKeys';
import { spreadStep } from './spread';
import { usePdfDocument } from './usePdfDocument';
import { SepiaFilter } from './SepiaFilter';
import { SaveChip } from '../../annotations/SaveChip';
import { AnnotationTools } from './AnnotationTools';
import { AnnotationPopover } from '../../annotations/AnnotationPopover';
import { openPopover } from '../../annotations/annotateTab';
import { startNote } from '../../annotations/startNote';
import { visibleCentre } from '../../annotations/notePoint';
import { annotateSelection, liveTextSelection } from '../../annotations/annotateSelection';
import { createStageSelection, type FocusMove, type StageSelection } from './stageSelection';
import { useToolbarFold } from './useToolbarFold';
import { ViewMenu } from './ViewMenu';
import { ZoomField } from './ZoomField';
import { clampZoom } from './zoom';
import { currentCiteOfJump } from '../../tutor/tutorStore';
import { useKeyboardOpenFocus } from '../stageFocus';

type PageJump = Extract<PendingJump, { kind: 'page' }>;

const PAGE_SAVE = { kind: 'debounce', ms: 300 } as const;

/** The PDF reader: the 44 px toolbar (page field and page turns) over the stage that the pdf.js viewer fills. */
export function PdfReader({ item }: { item: LibraryItem }) {
  const scope = useReaderScope();
  const shown = useReaderShown();
  const open = usePdfDocument(item.assetId);
  /** The viewer's last reported place, kept for the unmount flush: by then the viewer may be gone. */
  const latestRef = useRef<LatestPosition | null>(null);
  const pos = usePosition(item, PAGE_SAVE, () => latestRef.current);
  const pdf = useReader((s) => s.pdf);
  const handle = useReader((s) => s.handle);
  const [restored, setRestored] = useState(false);
  /** The document opened but the viewer could not show it. */
  const [viewFailed, setViewFailed] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  useKeyboardOpenFocus(stageRef, shown);
  /** The view's scroller, as the view reports it: the scroll bar watch follows a view that mounts again. */
  const [scroll, setScroll] = useState<HTMLElement | null>(null);
  const ready = pdf?.ready === true && handle !== null;
  const findOpen = useFind((s) => s.open);
  const history = useReader((s) => s.history);
  // A time jump is a video's: this reader takes only the page ones.
  const pendingJump = useReader((s) => (s.pendingJump?.kind === 'page' ? s.pendingJump : null));
  // A note row of 본문 일치: the annotation to go to; its record once the item's annotations are read (undefined before, null when it is gone).
  const noteJump = useReader((s) => (s.pendingJump?.kind === 'annotation' ? s.pendingJump : null));
  const noteRecord = useItemAnnotations(item.id, (s) => (noteJump === null || !s?.loaded ? undefined : (s.records.get(noteJump.annotationId) ?? null)));
  // A check question's row to show (spec 13.8): its card once the item's annotations are read (undefined before, null when it is gone).
  const cardJump = useReader((s) => (s.pendingJump?.kind === 'card' ? s.pendingJump : null));
  const cardRecord = useItemAnnotations(item.id, (s) => (cardJump === null || !s?.loaded ? undefined : (s.cards.find((c) => c.id === cardJump.cardId) ?? null)));
  const { run } = useCommands();
  const locked = open.status === 'password';
  const broken = open.status === 'failed' || viewFailed;
  const noPages = locked ? 'locked' : broken ? 'none' : null;
  // The annotation tools: usable once the pages are drawn and the item is outside the trash (the same rule as the keys' context); the bar folds the group when it is narrow.
  const toolbarRef = useRef<HTMLDivElement>(null);
  const trashed = useReader((s) => s.noPages.host === 'trashed');
  const annotTool = useAnnotate((s) => s.tool);
  /** What the stage's polite live region says now (the keyboard's pick, a mark made); an alternating tail lets the same words be said twice. */
  const [said, setSaid] = useState('');
  useEffect(() => {
    let flip = false;
    scope.say.current = (text) => setSaid(text + ((flip = !flip) ? '' : '\u00a0'));
    return () => {
      scope.say.current = null;
    };
  }, [scope]);
  /** The stage's keyboard selection (R-D21), made once per viewer: it keeps the end that ⇧ and an arrow move. (A hook: above the early returns.) */
  const picked = useRef<{ viewer: unknown; selection: StageSelection } | null>(null);
  const fold = useToolbarFold(toolbarRef, shown && !locked && !broken);
  // The tab's annotations are read once it is open (spec 7.1); the page's layers draw from the store as it fills.
  // A read that fails is no reason to hold the reader: a note jump waiting for the records is dropped then (the reader restores its saved page).
  const [noteLoadFailed, setNoteLoadFailed] = useState(false);
  useEffect(() => {
    setNoteLoadFailed(false);
    annotationsStore.getState().load(item.id).catch(() => setNoteLoadFailed(true));
  }, [item.id]);
  // The sidebar has no pages to list while the password is asked for or the document cannot be shown.
  useEffect(() => {
    scope.reader.getState().setNoPages('reader', noPages);
    return () => scope.reader.getState().setNoPages('reader', null);
  }, [noPages]);
  // The selection pop-up: the text selected in the pages (translation/); leaving the reader cancels what is in flight. A hidden tab
  // closes its pop-up and leaves the selection alone (the translation section keeps its text): clearing the selection here asks
  // nothing of main, whose cancel is for the whole window.
  useSelectionText(stageRef, ready && shown);
  const popupShown = usePopupShown();
  useEffect(() => () => scope.translation.getState().reset(), []);
  // The choice changed elsewhere while this reader is open (the settings window): off ends what runs, on goes on from the consent.
  const translationEnabled = usePrefs().data?.translation.enabled;
  const knownEnabled = useRef(translationEnabled);
  useEffect(() => {
    if (translationEnabled === undefined || translationEnabled === knownEnabled.current) return;
    knownEnabled.current = translationEnabled;
    scope.translation.getState().prefsChanged(translationEnabled);
  }, [translationEnabled]);
  // The item panel comes with the pages (ready) and takes width from the stage: the saved place is applied once the stage
  // has stopped changing size, or the resize that follows would read as a move and be saved as one.
  const [stageSettled, setStageSettled] = useState(false);
  useEffect(() => {
    const stage = stageRef.current;
    if (!ready || !stage || !shown) {
      setStageSettled(false);
      return;
    }
    let last = -1;
    let still = 0;
    let frame = 0;
    const tick = () => {
      const width = stage.clientWidth;
      still = width === last ? still + 1 : 0;
      last = width;
      if (still >= 2) setStageSettled(true);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [ready, shown]);
  // A classic scroll bar (a Mac with a mouse, Windows, Linux) takes room from the scroller's right edge: what floats over the stage
  // keeps its 16 from the visible edge, so the find bar is offset by that width (an overlay bar is 0). Read again whenever the scroller resizes.
  useEffect(() => {
    const stage = stageRef.current;
    if (!ready || !stage || !scroll || !shown) return;
    const measure = () => stage.style.setProperty('--stage-scrollbar', `${scroll.offsetWidth - scroll.clientWidth}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroll);
    return () => {
      observer.disconnect();
      stage.style.removeProperty('--stage-scrollbar');
    };
  }, [ready, shown, scroll]);
  const closeFind = () => {
    handle?.eventBus()?.dispatch('findbarclose', { source: null });
    scope.find.getState().closeBar();
    stageRef.current?.focus();
  };

  // The saved page is applied once, as soon as the pages exist and the stored position is known; the stage stays
  // hidden until then, so the reader never shows page 1 first.
  const restoredRef = useRef(false);
  const place = useRef<LatestPosition | null>(null);
  useEffect(() => {
    const bus = handle?.eventBus();
    if (!ready || !bus || !handle) return;
    const onArea = (e: { location: { pageNumber: number; top: number; left: number; rotation: number } }) => {
      const { pageNumber, top, left, rotation } = e.location;
      const state = scope.reader.getState().pdf;
      if (!state) return;
      const zoom = state.zoom;
      // The location is the page at the top of the stage; the progress counts the furthest page in view (spec 5).
      const viewer = handle.viewer();
      const container = viewer?.container;
      const visible: PageSpan[] = [];
      // The same rule along the flow: a sideways flow counts the pages by their extent across and the scroll by its width.
      const sideways = state.scroll === 'horizontal';
      if (viewer && container) {
        for (const v of (viewer._getVisiblePages() as { views: Array<{ id: number; view: { div: HTMLElement } }> }).views) {
          const div = v.view.div;
          const start = sideways ? div.offsetLeft + div.clientLeft : div.offsetTop + div.clientTop;
          visible.push({ number: v.id, top: start, bottom: start + (sideways ? div.clientWidth : div.clientHeight) });
        }
      }
      const alongFlow = container && sideways ? { scrollTop: container.scrollLeft, clientHeight: container.clientWidth, scrollHeight: container.scrollWidth } : container;
      const furthest = alongFlow ? furthestPageSeen(pageNumber, state.pagesCount, alongFlow, visible, state.scroll === 'page' ? 'page' : 'scroll') : pageNumber;
      const next: LatestPosition = {
        locator: { kind: 'pdf', pageIndex: pageNumber - 1, top, left, zoom: typeof zoom === 'number' ? clampZoom(zoom) : zoom, rotation: rotation as 0 | 90 | 180 | 270,
          // The default modes are left out, so a document that was never switched keeps the locator it always had.
          ...(state.scroll !== 'vertical' ? { scroll: state.scroll } : {}),
          ...(state.spread !== 'none' ? { spread: state.spread } : {}),
          pages: state.pagesCount,
        },
        progress: ratio(furthest, state.pagesCount),
      };
      place.current = next;
      // Before the saved place is applied the viewer reports its own start (page 1): that is never saved.
      if (!restoredRef.current) return;
      latestRef.current = next;
      pos.update(next.locator, next.progress);
    };
    bus.on('updateviewarea', onArea);
    return () => bus.off('updateviewarea', onArea);
  }, [ready, handle, pos.update]);

  // A document that cannot be shown drops the page a 본문 일치 row left, also one left while this notice is up.
  useEffect(() => {
    if ((pendingJump || noteJump || cardJump) && !keepsPendingJump(open.status, viewFailed)) scope.reader.getState().setPendingJump(null);
  }, [pendingJump, noteJump, cardJump, open.status, viewFailed]);

  /**
   * A 본문 일치 row's page is shown: the find bar opens on its query and searches, and pdf.js starts at the current page, so its
   * first match is on this one. Taken once.
   */
  const showMatch = (j: PageJump) => {
    scope.reader.getState().setPendingJump(null);
    // A tutor chip of another material (no query): no find bar; the paragraph is marked, else the page is outlined as a chip here does.
    if (j.query === '') {
      const ring = currentCiteOfJump(j);
      if (ring !== null) scope.tutor.getState().setCurrentCite(ring);
      if (j.paragraph) void handle?.markParagraph(j.pageIndex, j.paragraph).then((mark) => (mark === 'unmapped' ? handle.flashPage(j.pageIndex) : undefined));
      else handle?.flashPage(j.pageIndex);
      return;
    }
    scope.find.getState().openBar(j.query);
    const bus = handle?.eventBus();
    if (bus) dispatchFind(bus, j.query, '');
  };

  // The restore waits for both the pages and the stored position, and is applied once; saves start from the place it reached.
  // Only while the tab is shown. `stageSettled` is set in a frame and put back by the effect above only after the tab is hidden, and
  // React draws an update still waiting (the frame's) with the hide's own: the render that hides the tab can be the one that settles
  // the stage. A restore then would jump in a display: none stage, which pdf.js cannot scroll ("offsetParent is not set -- cannot
  // scroll", CI 42447621731), and the saved place would count as applied.
  useEffect(() => {
    if (!shown || !ready || !pdf?.sized || !stageSettled || !pos.loaded || restored || !handle) return;
    // A note row opened this reader: its page is read from the annotation, so the restore waits for the records (a gone one is no jump).
    if (noteJump && noteRecord === undefined && !noteLoadFailed) return;
    if (cardJump && cardRecord === undefined && !noteLoadFailed) return;
    const saved = pos.saved?.locator.kind === 'pdf' ? pos.saved.locator : undefined;
    // A 본문 일치 row opened this reader: it is placed at that page (in the saved zoom, rotation and modes), never first at the saved place.
    const pending = scope.reader.getState().pendingJump;
    const jump = pending?.kind === 'page' ? pending : null;
    const notePage = noteRecord ? (annotationBounds(noteRecord)?.pageIndex ?? null) : cardRecord?.anchor.kind === 'pdf' ? cardRecord.anchor.pageIndex : null;
    const index = jump ? restorePageIndex({ kind: 'pdf', pageIndex: jump.pageIndex }, pdf.pagesCount) : notePage !== null ? restorePageIndex({ kind: 'pdf', pageIndex: notePage }, pdf.pagesCount) : restorePageIndex(pos.saved?.locator, pdf.pagesCount);
    place.current = null;
    // restore() ends in viewer.update(), which dispatches updateviewarea at once (pdf.js 6.4.299), so `place` is the real place here.
    // Were it not (no visible page), the saver would start from a page-only locator and the first report would write one full row.
    handle.restore(saved, index, jump || notePage !== null ? 'page' : 'saved');
    const start = place.current as LatestPosition | null;
    pos.markRestored(start?.locator ?? { kind: 'pdf', pageIndex: index });
    restoredRef.current = true;
    setRestored(true);
    if (jump) showMatch(jump);
  }, [shown, ready, stageSettled, pos.loaded, pos.saved, pos.markRestored, restored, pdf, handle, noteJump, noteRecord, cardJump, cardRecord, noteLoadFailed]);

  // The records could not be read: the jump has nothing to go to.
  useEffect(() => {
    if ((noteJump && noteRecord === undefined) || (cardJump && cardRecord === undefined)) {
      if (noteLoadFailed) scope.reader.getState().setPendingJump(null);
    }
  }, [noteJump, cardJump, noteLoadFailed, noteRecord, cardRecord]);

  // A check question's row for a reader that is placed (spec 13.8): the 필기 pane shown with that row chosen and flashed, then the row's press (its page
  // from the top). Only while shown and settled, as the restore. A card that is gone (deleted since) drops the jump.
  useEffect(() => {
    if (!cardJump || cardRecord === undefined || !shown || !restored || !stageSettled || !handle) return;
    scope.reader.getState().setPendingJump(null);
    if (cardRecord === null || cardRecord.anchor.kind !== 'pdf') return;
    saveSetting('reader.nav', 'notes');
    unfoldSidebar();
    scope.annotate.getState().patch({ rowFlash: cardRecord.id });
    pressCardRow(scope, cardRecord);
  }, [cardJump, cardRecord, shown, restored, stageSettled, handle]);

  // A note row of 본문 일치 for a reader that is placed: the notes pane's press on that annotation (its page, its top edge a third down the stage, its
  // flash, selected). Only while shown and settled, as the restore. An annotation that is gone (deleted since the search) drops the jump.
  useEffect(() => {
    if (!noteJump || noteRecord === undefined || !shown || !restored || !stageSettled || !handle) return;
    scope.reader.getState().setPendingJump(null);
    if (noteRecord !== null) handle.goToAnnotation(noteJump.annotationId);
  }, [noteJump, noteRecord, shown, restored, stageSettled, handle]);

  // A row of 본문 일치 for a reader already placed: a jump (recorded for back, as the page field's), then the find bar. Only while
  // shown and settled, as the restore: pdf.js cannot scroll a hidden stage.
  useEffect(() => {
    if (!pendingJump || !shown || !restored || !stageSettled || !handle) return;
    handle.jumpToPage(pendingJump.pageIndex + 1);
    showMatch(pendingJump);
  }, [pendingJump, shown, restored, stageSettled, handle]);

  // A final state (design-spec 6): no reader controls that cannot work, only the notice.
  if (open.status === 'failed' || viewFailed) return <PdfErrorNotice item={item} />;
  if (open.status === 'password') return <PasswordPrompt item={item} wrong={open.wrong} checking={open.checking} onSubmit={open.submit} />;

  const stageSelection = (): StageSelection | null => {
    const doc = handle?.document() ?? null;
    const viewer = handle?.viewer() ?? null;
    const scroller = stageRef.current?.querySelector<HTMLElement>('.pdf-scroll') ?? null;
    if (!doc || !viewer || !scroller) return null;
    if (picked.current?.viewer !== viewer) picked.current = { viewer, selection: createStageSelection({ doc, viewer, scroller, onHold: (range) => (scope.pick.current = range) }) };
    return picked.current.selection;
  };
  /**
   * ↩ picks the line nearest the centre of the stage, ⇧→ ⇧← move the end of the pick by a word, ⇧↓ ⇧↑ by a line, esc lets go of it (R-D21). Only where the text
   * is the tool's: the select, the highlight and the underline tool (the note tool's ↩ is its own, the pen and the eraser take no text), and only with the focus on
   * the page itself, not on a link or a control inside the stage. Returns whether the key was taken.
   */
  const keyboardSelection = (e: KeyboardEvent<HTMLDivElement>): boolean => {
    if (isComposingKey(e.nativeEvent) || e.altKey || e.ctrlKey || e.metaKey || isEditing(e.target as Element)) return false;
    const tool = scope.annotate.getState().tool;
    if (tool !== 'select' && tool !== 'highlight' && tool !== 'underline' && tool !== 'note') return false;
    if ((e.target as Element).closest('a, button, input, textarea, select, [contenteditable], [role="button"], [role="slider"]')) return false;
    // The note tool's ↩ is a note at the middle of what the stage shows of the page at its middle (spec 5.4); it takes no text and no selected mark's pop-over, so a row of notes goes on.
    if (tool === 'note') {
      if (e.key !== 'Enter' || e.shiftKey) return false;
      e.preventDefault();
      if (!e.repeat) noteAtCentre();
      return true;
    }
    if (e.key === 'Escape') {
      if (!liveTextSelection()) return false;
      e.preventDefault();
      stageSelection()?.clear() ?? window.getSelection()?.removeAllRanges();
      return true;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (e.repeat) return true;
      const pick = stageSelection();
      const held = pick?.heldRange() ?? null;
      // A mark is selected and no pick is held: ↩ opens that mark's pop-over, with the focus in its note field (spec 6, carry-over of Task 12), and picks no line.
      const chosen = scope.annotate.getState().selected;
      const mark = chosen === null || held !== null ? undefined : annotationsStore.getState().items[item.id]?.records.get(chosen);
      if (mark) {
        openPopover(scope.annotate, mark.id, { focusNote: mark.type !== 'ink' });
        return true;
      }
      if (held === null) {
        scope.contextPress.end(); // a context press whose release the native menu swallowed: this pick is the user's own
        void pick?.selectLine().then((ok) => scope.say.current?.(ok ? t.annotations.said.picked : t.annotations.said.noTextInView));
      }
      // A second ↩ on a pick that is still held: under the highlight and the underline tool it makes the mark (and lets the pick go); with no tool on, the pick stays.
      else if (tool !== 'select') void annotateSelection(scope, tool, { range: held.cloneRange() }).then((made) => (made === 'made' ? pick?.clear() : undefined));
      return true;
    }
    const move: FocusMove | null = !e.shiftKey ? null : e.key === 'ArrowRight' ? 'wordForward' : e.key === 'ArrowLeft' ? 'wordBack' : e.key === 'ArrowDown' ? 'lineDown' : e.key === 'ArrowUp' ? 'lineUp' : null;
    if (move === null) return false;
    e.preventDefault();
    void stageSelection()?.extend(move);
    return true;
  };
  /** ↩ with the note tool: a note at the middle of the visible part of the page at the stage's middle (T1b L11's rule), its pop-over open for writing. */
  const noteAtCentre = () => {
    const viewer = handle?.viewer() as { _getVisiblePages(): { views: Array<{ id: number; view: { div: HTMLElement; viewport?: { width: number; height: number; convertToPdfPoint(x: number, y: number): number[] } } }> } } | null | undefined;
    const scroller = stageRef.current?.querySelector<HTMLElement>('.pdf-scroll');
    if (!viewer || !scroller) return;
    const views = viewer._getVisiblePages().views;
    const boxes = views.map((v) => {
      const r = v.view.div.getBoundingClientRect();
      return { pageIndex: v.id - 1, box: { left: r.left, top: r.top, width: r.width, height: r.height } };
    });
    const at = visibleCentre(boxes, scroller.getBoundingClientRect());
    const view = at === null ? undefined : views.find((v) => v.id - 1 === at.pageIndex)?.view;
    const box = at === null ? undefined : boxes.find((b) => b.pageIndex === at.pageIndex)?.box;
    if (at === null || !view?.viewport || !box || box.width === 0 || box.height === 0) return;
    const [x, y] = view.viewport.convertToPdfPoint((at.x * view.viewport.width) / box.width, (at.y * view.viewport.height) / box.height) as [number, number];
    startNote(scope, { revisionId: item.revisionId, pageIndex: at.pageIndex, x, y });
  };
  const onStageKey = (e: KeyboardEvent<HTMLDivElement>) => {
    // The pop-over is a child of the stage: its keys are its own (the colour dots' arrows, ↩ in its field), not the page's.
    if ((e.target as Element).closest('.annot-pop')) return;
    // esc closes the pop-up first; the find bar keeps its own esc for the next press.
    if (e.key === 'Escape' && popupShown && !isComposingKey(e.nativeEvent)) {
      e.preventDefault();
      dismissPopup(scope);
      return;
    }
    if (e.key === 'Escape' && findOpen && !isComposingKey(e.nativeEvent)) {
      e.preventDefault();
      closeFind();
      return;
    }
    if (!handle) return;
    if (keyboardSelection(e)) return;
    const action = stageKeyAction(e.nativeEvent, isEditing(e.target as Element), pdf?.scroll);
    if (!action) return;
    e.preventDefault();
    if (action === 'nextPage') return handle.next();
    if (action === 'previousPage') return handle.previous();
    const scroll = stageRef.current?.querySelector<HTMLElement>('.pdf-scroll');
    if (!scroll) return;
    if (action === 'screenRight' || action === 'screenLeft') scroll.scrollBy({ left: (action === 'screenRight' ? 1 : -1) * scroll.clientWidth * SCREEN_STEP });
    else if (action === 'pageForward' || action === 'pageBack') {
      const step = pageStepAction(action, scroll);
      if (step.kind === 'scroll') scroll.scrollBy({ top: step.top });
      else if (step.direction === 'next') handle.next();
      else handle.previous();
    } else scroll.scrollBy({ top: (action === 'screenDown' ? 1 : -1) * scroll.clientHeight * SCREEN_STEP });
  };

  // The side buttons of a mouse: 3 is back, 4 forward. The browser's own history would take the window back, so the press is
  // stopped as well; the release does the move.
  const onStageMouseDown = (e: MouseEvent<HTMLDivElement>) => {
    if (e.button === 3 || e.button === 4) e.preventDefault();
  };
  const onStageMouseUp = (e: MouseEvent<HTMLDivElement>) => {
    if (e.button !== 3 && e.button !== 4) return;
    e.preventDefault();
    if (e.button === 3) handle?.historyBack();
    else handle?.historyForward();
  };

  const page = restored && pdf ? pdf.pageNumber : null;
  const total = pdf?.pagesCount ?? 0;
  // A spread turns two pages: its last one has nothing to go on to even when the page shown is not the document's last.
  const spread = pdf?.spread ?? 'none';
  const hasNext = page !== null && spreadStep(page, total, spread, 'next') !== null;
  const hasPrevious = page !== null && spreadStep(page, total, spread, 'previous') !== null;
  return (
    <div className="reader">
      <SepiaFilter />
      <TranslationStatus />
      <div ref={toolbarRef} className="reader-toolbar" role="toolbar" aria-label={t.reader.pdfTools} data-testid="reader-toolbar">
        {/* Back and forward join the page group at its start: the places a link, the outline, a thumbnail or the page field left. */}
        <div className="history-nav">
          <IconButton
            icon={ArrowLeft}
            label={commandLabel(commandById('nav.historyBack'), currentPlatform())}
            accelerator={commandById('nav.historyBack').accelerator}
            testId="pdf-history-back"
            isDisabled={!restored || !canGoBack(history)}
            disabledReason={restored ? t.reader.noHistoryBack : t.reader.opening}
            onPress={() => handle?.historyBack()}
          />
          <IconButton
            icon={ArrowRight}
            label={commandLabel(commandById('nav.historyForward'), currentPlatform())}
            accelerator={commandById('nav.historyForward').accelerator}
            testId="pdf-history-forward"
            isDisabled={!restored || !canGoForward(history)}
            disabledReason={restored ? t.reader.noHistoryForward : t.reader.opening}
            onPress={() => handle?.historyForward()}
          />
        </div>
        <PageField page={page} total={total} onGo={(n) => handle?.jumpToPage(n)} onEscape={() => stageRef.current?.focus()} />
        {/* "/ N" has the room of "/ 000" at least, so a document of another page count does not move what follows it. */}
        <span className="page-count-slot">
          <span className="page-count num" data-testid="pdf-page-count">
            {total > 0 ? t.reader.pageOf(total) : ''}
          </span>
        </span>
        {/* Pages run top to bottom: up/down chevrons, never the toolbar's back chevron. */}
        <span className="page-turns">
          <IconButton
            icon={ChevronUp}
            label={t.reader.prevPage}
            testId="pdf-prev"
            isDisabled={!hasPrevious}
            disabledReason={page === null ? t.reader.opening : t.reader.firstPage}
            onPress={() => handle?.previous()}
          />
          <IconButton
            icon={ChevronDown}
            label={t.reader.nextPage}
            testId="pdf-next"
            isDisabled={!hasNext}
            disabledReason={page === null ? t.reader.opening : t.reader.lastPage}
            onPress={() => handle?.next()}
          />
        </span>
        <span className="spacer" />
        <ZoomField onEscape={() => stageRef.current?.focus()} />
        <span className="spacer" />
        <AnnotationTools itemId={item.id} usable={ready && !trashed} reason={ready ? undefined : t.reader.opening} folded={fold === 1} />
        <SaveChip itemId={item.id} narrow={fold === 1} />
        {fold === 0 && <span className="toolbar-sep" role="separator" aria-orientation="vertical" data-annot-sep="" />}
        <IconButton
          icon={Search}
          label={commandLabel(commandById('library.find'), currentPlatform(), { view: 'viewer' })}
          accelerator={commandById('library.find').accelerator}
          isOn={findOpen}
          testId="pdf-find"
          isDisabled={!ready}
          disabledReason={t.reader.opening}
          onPress={() => (findOpen ? closeFind() : run('library.find'))}
        />
        <ViewMenu />
        <span className="toolbar-sep" role="separator" aria-orientation="vertical" />
        <InspectorToggle pending={!ready} />
      </div>
      {/* A named, focusable scroll area (keyboard scrolling) is a region: aria-label on a plain div names nothing. */}
      <div className="visually-hidden" role="status" aria-live="polite" data-testid="pdf-said">{said}</div>
      <div ref={stageRef} className="pdf-stage" role="region" tabIndex={0} aria-label={t.reader.pdfStage} aria-description={t.reader.pdfStageKeys} data-testid="pdf-stage" data-annotation-keys="" data-annot-tool={annotTool} onKeyDown={onStageKey} onMouseDown={onStageMouseDown} onMouseUp={onStageMouseUp}>
        {findOpen && ready && <FindBar onClose={closeFind} />}
        {ready && <SelectionPopup stageRef={stageRef} />}
        {ready && <AnnotationPopover stageRef={stageRef} itemId={item.id} />}
        {ready && <RegionTool revisionId={item.revisionId} stage={stageRef.current} />}
        {open.status === 'ready' && <PdfDocumentView doc={open.doc} revisionId={item.revisionId} restored={restored} onFailed={() => setViewFailed(true)} onScroller={setScroll} />}
      </div>
    </div>
  );
}

/**
 * The current page as an editable number. ↩ goes there; a value that is not a page of the document comes back as it was,
 * and esc gives the focus back to the stage.
 */
function PageField({ page, total, onGo, onEscape }: { page: number | null; total: number; onGo(n: number): void; onEscape(): void }) {
  const scope = useReaderScope();
  const totalId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (page === null ? '' : String(page));
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (isComposingKey(e)) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      const n = parsePage(draft, total);
      if (n !== null) onGo(n);
      setDraft(null);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setDraft(null);
      onEscape();
    }
  };
  return (
    <>
    <input
      ref={scope.pageField}
      className="page-field num"
      inputMode="numeric"
      autoComplete="off"
      spellCheck={false}
      aria-label={t.reader.pageField}
      aria-describedby={totalId}
      placeholder="…"
      disabled={page === null}
      value={shown}
      data-testid="pdf-page-field"
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={() => setDraft(null)}
      onKeyDown={onKeyDown}
    />
    {/* The document's length stays in the field's description when the visible "/ N" is cut (never display: none, which leaves the tree). */}
    <span id={totalId} className="visually-hidden">{total > 0 ? t.reader.pageTotal(total) : ''}</span>
    </>
  );
}
