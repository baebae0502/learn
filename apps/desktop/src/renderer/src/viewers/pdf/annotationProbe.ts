import type { PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs';
import type { AnnotationTool, AnnotationType } from '@learn/domain';
import { annotationsStore, type SaveState } from '../../annotations/annotationStore';
import { inkPathPoints } from '../inkSmooth';
import { readerScopes } from '../readerScope';
import { layerLog, trackLayers } from './annotationLayer';
import { latencyLog, trackLatency } from './penInput';

/** What a test sees of one annotation on a page: its elements' boxes and points in CSS pixels of the page div, as drawn. */
export interface DrawnAnnotation {
  id: string;
  type: AnnotationType;
  box: { left: number; top: number; right: number; bottom: number };
  points?: Array<[number, number]>;
  mark?: [number, number];
}

/**
 * E2E only (the page's address carries e2e=1 in an unpackaged test run). Added to `window.__learnAnnotations` (the store, annotationStore.ts)
 * by the PDF view that has the screen: `drawn` reads the page div's DOM, so it checks the layers and not the model that made them; `toPdf` is
 * pdf.js's own conversion of a point of the page div; `state` is one item's store and tab state.
 */
export interface LearnAnnotationsProbe {
  drawn(pageIndex: number): DrawnAnnotation[];
  toPdf(pageIndex: number, x: number, y: number): [number, number];
  /** One entry for each point the pen has drawn since the probe went on: the event's own time and the time of the frame that drew it (both `performance.now()`'s clock). Spec 19. */
  latency(): Array<{ eventMs: number; frameMs: number }>;
  /** One entry for each build of a page's layers since the probe went on: how many records it drew and how long it took (ms). Spec 19. */
  layerTimes(): Array<{ records: number; ms: number }>;
  state(itemId: string): { loaded: boolean; save: SaveState; undo: number; redo: number; tool: AnnotationTool; selected: string | null; popover: string | null; draft: string | null };
}

type PageView = { div?: HTMLElement; viewport?: { width: number; height: number; convertToPdfPoint(x: number, y: number): number[] } };

const KEYS = ['drawn', 'toPdf', 'state', 'latency', 'layerTimes'] as const;

export default function installAnnotationProbe(o: { viewer: PDFViewer }): (() => void) & { claim(): void } {
  const view = (pageIndex: number): Required<PageView> => {
    const v = o.viewer.getPageView(pageIndex) as PageView | undefined;
    if (!v?.div || !v.viewport) throw new Error(`page ${pageIndex} is not drawn`);
    return v as Required<PageView>;
  };
  const probe: LearnAnnotationsProbe = {
    drawn: (pageIndex) => {
      const { div } = view(pageIndex);
      const page = div.getBoundingClientRect();
      const rel = (r: DOMRect) => ({ left: r.left - page.left, top: r.top - page.top, right: r.right - page.left, bottom: r.bottom - page.top });
      const byId = new Map<string, DrawnAnnotation>();
      for (const el of div.querySelectorAll<HTMLElement | SVGElement>('[data-annot-id]')) {
        // A ring and a tail are the selection's and a note's, not the annotation's own drawing.
        if (el.classList.contains('annot-ring') || el.classList.contains('annot-tail')) continue;
        const id = el.dataset['annotId']!;
        const box = rel(el.getBoundingClientRect());
        const mine = byId.get(id);
        if (!mine) byId.set(id, { id, type: el.dataset['annotType'] as AnnotationType, box });
        else mine.box = { left: Math.min(mine.box.left, box.left), top: Math.min(mine.box.top, box.top), right: Math.max(mine.box.right, box.right), bottom: Math.max(mine.box.bottom, box.bottom) };
        const found = byId.get(id)!;
        if (el.dataset['annotType'] === 'note') found.mark = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
        if (el.tagName.toLowerCase() === 'path') {
          const svg = (el as SVGElement).ownerSVGElement!;
          const [, , vw, vh] = svg.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
          const svgBox = svg.getBoundingClientRect();
          found.points = inkPathPoints(el.getAttribute('d')!).map((m) => {
            // A stroke carried to another turn of the page has a transform on its path: the points are where it puts them.
            const t = el.getAttribute('transform');
            const q = t === null ? { x: m[0], y: m[1] } : new DOMMatrix(t).transformPoint({ x: m[0], y: m[1] });
            return [(q.x / vw!) * svgBox.width + (svgBox.left - page.left), (q.y / vh!) * svgBox.height + (svgBox.top - page.top)];
          });
        }
      }
      return [...byId.values()];
    },
    toPdf: (pageIndex, x, y) => {
      const { div, viewport } = view(pageIndex);
      const box = div.getBoundingClientRect();
      const p = viewport.convertToPdfPoint((x * viewport.width) / box.width, (y * viewport.height) / box.height);
      return [p[0]!, p[1]!];
    },
    latency: () => latencyLog.map((l) => ({ ...l })),
    layerTimes: () => layerLog.map((l) => ({ ...l })),
    state: (itemId) => {
      const it = annotationsStore.getState().items[itemId];
      const tab = readerScopes.peek(itemId)?.annotate.getState();
      return {
        loaded: it?.loaded ?? false,
        save: it?.save ?? { state: 'idle', since: 0, savedAt: null, code: null, unsaved: 0, refused: 0, touched: false },
        undo: it?.stacks.undo.length ?? 0,
        redo: it?.stacks.redo.length ?? 0,
        tool: tab?.tool ?? 'select',
        selected: tab?.selected ?? null,
        popover: tab?.popover ?? null,
        draft: tab?.draft?.id ?? null,
      };
    },
  };
  const put = () => {
    if (window.__learnAnnotations) Object.assign(window.__learnAnnotations, probe);
    trackLatency(true);
    trackLayers(true);
  };
  put();
  const remove = () => {
    const w = window.__learnAnnotations;
    if (w && w.drawn === probe.drawn) {
      for (const k of KEYS) delete w[k];
      trackLatency(false);
      trackLayers(false);
    }
  };
  return Object.assign(remove, { claim: put });
}
