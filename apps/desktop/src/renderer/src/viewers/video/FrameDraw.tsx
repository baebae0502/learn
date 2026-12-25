import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { CircleAlert, Eraser, PenLine } from 'lucide-react';
import type { AnnotationRecord, FrameBox } from '@learn/domain';
import { annotationsStore, useItemAnnotations } from '../../annotations/annotationStore';
import { endFrameDrawing, pressTool } from '../../annotations/annotateTab';
import { useToolRoving } from '../../annotations/useToolRoving';
import { ColorMenu } from '../../annotations/ColorMenu';
import { drawColorNow, inkSizeNow } from '../../annotations/drawSettings';
import { inkPathPoints } from '../inkSmooth';
import { saveSetting } from '../../data/saveSetting';
import { t } from '../../strings';
import { Button, IconButton } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { Tooltip } from '../../ui/Tooltip';
import { currentPlatform, readWindowParams } from '../../ui/platform';
import { showToast } from '../../ui/toasts';
import { isContextPress } from '../../translation/secondaryPress';
import { useVideoStage } from '../../shell/videoStage';
import { createFrameEraserSession, eraseFrameCard, FRAME_ERASER_REACH_PX, type FrameEraserSession } from '../pdf/eraser';
import { attachFramePen } from '../pdf/penInput';
import { toolTip } from '../pdf/annotationToolDefs';
import { unfoldSidebar } from '../pdf/readerActions';
import { useAnnotate, useReaderScope, useReaderShown } from '../readerScope';
import { overlayCards } from './frameOverlay';
import { overlayDraw, stageFrameBox } from './frameStage';
import { memoClock } from './memoRows';
import { patchMemos, useVideo } from './videoStore';

type Card = Extract<AnnotationRecord, { type: 'frame' }>;
const NONE: ReadonlySet<number> = new Set();

/** The frame box in the stage's own px, measured again whenever the stage, the picture's element or the video's size changes (spec 10.3, AC04). */
function useFrameRect(stage: RefObject<HTMLElement | null>, video: RefObject<HTMLVideoElement | null>): FrameBox | null {
  const [box, setBox] = useState<FrameBox | null>(null);
  useEffect(() => {
    const host = stage.current;
    const v = video.current;
    if (!host || !v) return;
    const measure = () => {
      // A tab that is not shown reads a box of 0: nothing is drawn, and the next real size draws it.
      const next = stageFrameBox({ left: v.offsetLeft, top: v.offsetTop, width: v.clientWidth, height: v.clientHeight }, { width: v.videoWidth, height: v.videoHeight });
      setBox((prev) => (prev && next && prev.left === next.left && prev.top === next.top && prev.width === next.width && prev.height === next.height ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    observer.observe(v);
    v.addEventListener('loadedmetadata', measure);
    v.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      v.removeEventListener('loadedmetadata', measure);
      v.removeEventListener('resize', measure);
    };
  }, [stage, video]);
  return box;
}

/** What a test sees of the overlay (E2E only): the frame box in client px and every stroke's points in client px. */
export interface FrameProbe {
  framePaths(): { box: FrameBox; strokes: Array<Array<[number, number]>> } | null;
}

function readFramePaths(stage: HTMLElement): ReturnType<FrameProbe['framePaths']> {
  const svg = stage.querySelector<SVGSVGElement>('svg.frame-overlay');
  if (!svg) return null;
  const r = svg.getBoundingClientRect();
  const [, , vw, vh] = (svg.getAttribute('viewBox') ?? '0 0 1 1').split(' ').map(Number) as [number, number, number, number];
  const strokes = [...svg.querySelectorAll('path')].map((path) =>
    inkPathPoints(path.getAttribute('d') ?? '').map((m): [number, number] => [r.left + (m[0] / vw) * r.width, r.top + (m[1] / vh) * r.height]),
  );
  return { box: { left: r.left, top: r.top, width: r.width, height: r.height }, strokes };
}

/** The ink as the live canvas paints it: the `-ink-dark` value of the colour (a picture is dark), read as a CSS colour. */
function inkCss(host: HTMLElement, color: number): string {
  const probe = document.createElement('span');
  probe.style.color = `var(--annot-${color}-ink-dark)`;
  host.append(probe);
  const css = getComputedStyle(probe).color;
  probe.remove();
  return css;
}

/**
 * Everything the stage draws for a still frame (spec 10.3, 10.4): the cards' strokes over the paused frame at its time, and while a card is being drawn on the bar,
 * the surface (the frame box itself, so a press in a letterbox reaches nothing), the pen and the eraser on it, and the one line a failed capture says. The drawing
 * ends on a play, a seek, a tab that is no longer shown, the stage mode and the card going; a resize only measures the box again.
 */
export function FrameDraw({ stage, video, itemId }: { stage: RefObject<HTMLDivElement | null>; video: RefObject<HTMLVideoElement | null>; itemId: string }) {
  const scope = useReaderScope();
  const store = scope.video;
  const tab = scope.annotate;
  const shown = useReaderShown();
  const drawingId = useAnnotate((s) => s.frameDrawing);
  const tool = useAnnotate((s) => s.tool);
  const playing = useVideo((s) => s.playing);
  const timeMs = useVideo((s) => s.timeMs);
  const frameMs = useVideo((s) => s.frameMs);
  const durationMs = useVideo((s) => s.durationMs);
  const note = useVideo((s) => s.frameNote);
  const staged = useVideoStage((s) => s.on);
  const records = useItemAnnotations(itemId, (s) => s?.records);
  const box = useFrameRect(stage, video);
  const drawing = drawingId !== null;
  const card = drawingId !== null ? records?.get(drawingId) : undefined;
  const cardNow = (): Card | null => {
    const id = tab.getState().frameDrawing;
    const r = id !== null ? annotationsStore.getState().items[itemId]?.records.get(id) : undefined;
    return r?.type === 'frame' ? r : null;
  };

  // The ends of the drawing: it is over when the picture is no longer the frame the card stands on, or no longer ours to draw on.
  const gone = drawing && card === undefined && records !== undefined;
  useEffect(() => {
    if (drawing && (playing || staged || !shown || gone)) endFrameDrawing(tab, () => !gone);
  }, [drawing, playing, staged, shown, gone, tab]);
  useEffect(() => {
    const v = video.current;
    if (!drawing || !v) return;
    const seeking = () => endFrameDrawing(tab, () => true);
    v.addEventListener('seeking', seeking);
    return () => v.removeEventListener('seeking', seeking);
  }, [drawing, video, tab]);
  // The bar's own button is gone when the drawing ends, and the focus with it: it goes back to the camera button, or to the stage when that is not there
  // (spec 10.2.4 keeps it on the stage while drawing). A focus that is somewhere else (a play button, a row) stays where it is.
  const wasDrawing = useRef(false);
  useEffect(() => {
    const ended = wasDrawing.current && !drawing;
    wasDrawing.current = drawing;
    if (!ended || !shown) return;
    const frame = requestAnimationFrame(() => {
      const now = document.activeElement;
      if (now && now !== document.body) return;
      const camera = stage.current?.closest('.video-reader')?.querySelector<HTMLElement>('[data-testid="video-frame-memo"]:not([disabled]):not([aria-disabled="true"])');
      (camera ?? stage.current)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [drawing, shown, stage]);
  useEffect(
    () => () => {
      if (tab.getState().frameDrawing !== null) endFrameDrawing(tab, () => false);
    },
    [tab],
  );

  // The cards over the frame: those whose time the paused video stands on, and the one being drawn on.
  const ids = useMemo(() => {
    const shownIds = overlayCards(records ? [...records.values()] : [], { paused: !playing, timeMs, frameMs });
    return drawingId !== null && !shownIds.includes(drawingId) ? [...shownIds, drawingId] : shownIds;
  }, [records, playing, timeMs, frameMs, drawingId]);

  // The pen and the eraser on the surface.
  const [surface, setSurface] = useState<HTMLDivElement | null>(null);
  const [penHidden, setPenHidden] = useState<number | null>(null);
  const [going, setGoing] = useState<ReadonlySet<number>>(NONE);
  useEffect(() => {
    if (!surface || drawingId === null) return;
    const el = surface;
    const local = (): FrameBox => {
      const r = el.getBoundingClientRect();
      return { left: 0, top: 0, width: r.width, height: r.height };
    };
    const draws = (e: PointerEvent, which: 'pen' | 'eraser') =>
      tab.getState().tool === which && !isContextPress(e, currentPlatform()) && annotationsStore.getState().items[itemId]?.loaded === true;
    const stopPen = attachFramePen(el, {
      itemId,
      cardId: drawingId,
      box: local,
      settings: () => ({ color: drawColorNow(), size: inkSizeNow() }),
      active: (e) => draws(e, 'pen'),
      body: () => cardNow()?.body ?? null,
      hide: setPenHidden,
      refuse: () => showToast({ kind: 'info', title: t.annotations.frame.full, testId: 'frame-full' }),
      color: (c) => inkCss(stage.current ?? el, c),
    });
    let erasing: { pointerId: number; session: FrameEraserSession; over: boolean } | null = null;
    const point = (session: FrameEraserSession, e: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect();
      session.point(e.clientX - r.left, e.clientY - r.top);
    };
    const cancelErase = () => {
      if (!erasing || erasing.over) return;
      erasing.over = true;
      erasing.session.cancel();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancelErase();
    };
    const onDown = (e: PointerEvent) => {
      if (erasing || !draws(e, 'eraser') || !cardNow()) return;
      const session = createFrameEraserSession({
        strokes: () => cardNow()?.body.strokes ?? [],
        box: local,
        reachPx: FRAME_ERASER_REACH_PX,
        hide: (set) => setGoing(set.size === 0 ? NONE : set),
        erase: (indices) => {
          const c = cardNow();
          if (c) eraseFrameCard(annotationsStore.getState().act, c, indices);
        },
      });
      erasing = { pointerId: e.pointerId, session, over: false };
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // A pointer that is gone cannot be captured; the press alone erases.
      }
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onUp);
      point(session, e);
    };
    function onMove(e: PointerEvent) {
      if (!erasing || erasing.over || e.pointerId !== erasing.pointerId) return;
      const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      for (const ev of events.length > 0 ? events : [e]) point(erasing.session, ev);
    }
    function onUp(e: PointerEvent) {
      if (!erasing || e.pointerId !== erasing.pointerId) return;
      const { session, over } = erasing;
      erasing = null;
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {
        // Already released.
      }
      if (over) return;
      if (e.type === 'pointercancel') session.cancel();
      else session.end();
    }
    window.addEventListener('keydown', onKey, true);
    const stopTool = tab.subscribe((now) => {
      if (now.tool !== 'eraser') cancelErase();
    });
    el.addEventListener('pointerdown', onDown);
    return () => {
      stopPen();
      stopTool();
      window.removeEventListener('keydown', onKey, true);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      cancelErase();
      setPenHidden(null);
      setGoing(NONE);
    };
    // The surface and the card are what the handlers stand on; everything else is read when it is pressed.
  }, [surface, drawingId, itemId, tab, stage]);

  // E2E only: the overlay's strokes and box in client px (spec 20.2), from the DOM that is drawn.
  useEffect(() => {
    const host = stage.current;
    if (!shown || !host || !readWindowParams(window.location.search).e2e) return;
    const w = window.__learnAnnotations;
    if (!w) return;
    const probe = () => readFramePaths(host);
    w.framePaths = probe;
    return () => {
      if (window.__learnAnnotations?.framePaths === probe) delete window.__learnAnnotations.framePaths;
    };
  }, [shown, stage]);

  const rect = box ? ({ left: box.left, top: box.top, width: box.width, height: box.height } as CSSProperties) : undefined;
  return (
    <>
      {box && (
        <svg className="frame-overlay" viewBox={`0 0 ${box.width} ${box.height}`} style={rect} aria-hidden="true" data-testid="frame-overlay" data-cards={ids.join(' ')}>
          {ids.flatMap((id) => {
            const r = records?.get(id);
            if (r?.type !== 'frame') return [];
            const mine = id === drawingId;
            return overlayDraw(r.body.strokes, mine ? penHidden : null, mine ? going : NONE, { left: 0, top: 0, width: box.width, height: box.height }).map((p) => (
              <path
                key={`${id}:${p.index}`}
                d={p.d}
                className={p.going ? 'is-going' : undefined}
                data-annot-id={id}
                style={{ stroke: `var(--annot-${p.color}-ink-dark)`, strokeWidth: p.width, ...(p.going ? { strokeDasharray: `3 ${5 + p.width}` } : {}) }}
              />
            ));
          })}
        </svg>
      )}
      {drawing && box && <div ref={setSurface} className="frame-surface" style={rect} data-testid="frame-surface" />}
      {drawing && card?.type === 'frame' && <FrameBar itemId={itemId} card={card} clock={memoClock(card.anchor.kind === 'video' ? card.anchor.startMs : 0, durationMs)} tool={tool} />}
      {note !== null && (
        <div className="frame-note" role="status" data-testid="frame-note" style={{ top: (box ? box.top : 0) + 8 }}>
          <Icon icon={CircleAlert} size="md" />
          {note}
        </div>
      )}
    </>
  );
}

/** The bar of the drawing (spec 10.3): its name and the clock, the pen and the eraser, the colour, the way to the card's words, and the end. */
function FrameBar({ itemId, card, clock, tool }: { itemId: string; card: Card; clock: string; tool: string }) {
  const scope = useReaderScope();
  const platform = currentPlatform();
  const write = () => {
    unfoldSidebar();
    saveSetting('video.nav', 'memos');
    patchMemos(scope.video, { editing: card.id });
  };
  // The pen, the eraser and the colour are one group with one tab stop and the arrows between them, as the PDF toolbar's tools are.
  const roving = useToolRoving();
  const pen = toolTip('pen', tool as never, platform);
  const eraser = toolTip('eraser', tool as never, platform);
  return (
    <div className="frame-bar" role="toolbar" aria-label={t.annotations.frame.bar} data-testid="frame-bar">
      <div className="fb-title" data-testid="frame-title">
        {t.annotations.frame.drawing(clock)}
      </div>
      <div ref={roving.group} className="fb-mid" role="toolbar" aria-label={t.annotations.toolsGroup} data-arrow-group="" data-testid="frame-tools" onKeyDown={roving.onKeyDown} onFocus={roving.onFocus}>
        <IconButton icon={PenLine} label={pen.label} keys={pen.keys} hint={pen.hint} isOn={tool === 'pen'} aria-pressed={tool === 'pen'} excludeFromTabOrder={!roving.tabbable(0)} testId="frame-pen" onPress={() => pressTool(scope.annotate, 'pen')} />
        <IconButton icon={Eraser} label={eraser.label} keys={eraser.keys} hint={eraser.hint} isOn={tool === 'eraser'} aria-pressed={tool === 'eraser'} excludeFromTabOrder={!roving.tabbable(1)} testId="frame-eraser" onPress={() => pressTool(scope.annotate, 'eraser')} />
        <span className="fb-sep" role="separator" aria-orientation="vertical" />
        <ColorMenu itemId={itemId} isDisabled={false} recolor={false} excludeFromTabOrder={!roving.tabbable(2)} />
      </div>
      <div className="fb-right">
        <Tooltip label={t.annotations.frame.writeTip}>
          <Button size="small" testId="frame-write" onPress={write}>
            {t.annotations.frame.write}
          </Button>
        </Tooltip>
        <Tooltip label={t.annotations.frame.doneTip} keys="esc">
          <Button size="small" variant="primary" testId="frame-done" onPress={() => endFrameDrawing(scope.annotate)}>
            {t.annotations.frame.done}
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}
