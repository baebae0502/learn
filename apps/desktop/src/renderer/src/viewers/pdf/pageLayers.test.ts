import { describe, expect, it } from 'vitest';
import { PAGE_LAYER_ORDER, layerSlot } from './pageLayers';

/** A page div's children as class lists, the way pdf.js leaves them: the canvas wrapper, then (once drawn) its text layer, then the links. */
const page = (...children: string[]): string[][] => children.map((c) => c.split(' '));

describe('layerSlot: where a page layer of Learn goes among the page div\'s children (spec 4.2)', () => {
  /** Draws `kinds` one after another into `base`, each as the real draw does (its slot found, then inserted), and returns the classes in order. */
  const draw = (base: string[][], kinds: readonly (typeof PAGE_LAYER_ORDER)[number][]): string[] => {
    const kids = base.map((c) => [...c]);
    for (const kind of kinds) kids.splice(layerSlot(kids, kind), 0, [kind]);
    return kids.map((c) => c[0]!);
  };
  const canvas = page('canvasWrapper', 'textLayer', 'annotationLayer');

  it('puts the wash, the T1a/T1b marks, the ink and then the text layer after the canvas whatever order they are drawn in', () => {
    const want = ['canvasWrapper', 'learn-annot-wash', 'attached-layer', 'region-layer', 'cite-para-layer', 'learn-annot-ink', 'textLayer', 'annotationLayer'];
    expect(draw(canvas, ['learn-annot-wash', 'attached-layer', 'region-layer', 'cite-para-layer', 'learn-annot-ink'])).toEqual(want);
    expect(draw(canvas, ['learn-annot-ink', 'cite-para-layer', 'region-layer', 'attached-layer', 'learn-annot-wash'])).toEqual(want);
    expect(draw(canvas, ['region-layer', 'learn-annot-ink', 'attached-layer', 'learn-annot-wash', 'cite-para-layer'])).toEqual(want);
  });

  it('the live canvas of a pen stroke stands after the ink and before the text layer', () => {
    expect(PAGE_LAYER_ORDER.slice(-2)).toEqual(['learn-annot-ink', 'learn-annot-live']);
    expect(draw(canvas, ['learn-annot-live', 'learn-annot-ink', 'learn-annot-wash'])).toEqual(['canvasWrapper', 'learn-annot-wash', 'learn-annot-ink', 'learn-annot-live', 'textLayer', 'annotationLayer']);
  });

  it('a layer drawn again (the old one taken off first) lands in the same place: the order is stable across redraws', () => {
    const kids = [...canvas.map((c) => [...c])];
    for (const kind of PAGE_LAYER_ORDER) kids.splice(layerSlot(kids, kind), 0, [kind]);
    const before = kids.map((c) => c[0]);
    for (const again of ['attached-layer', 'learn-annot-wash', 'region-layer', 'learn-annot-ink'] as const) {
      kids.splice(kids.findIndex((c) => c[0] === again), 1);
      kids.splice(layerSlot(kids, again), 0, [again]);
      expect(kids.map((c) => c[0])).toEqual(before);
    }
  });

  it('without a canvas wrapper (a page not drawn yet) the layers still stand in order, at the front', () => {
    expect(draw(page('textLayer'), ['learn-annot-ink', 'attached-layer', 'learn-annot-wash'])).toEqual(['learn-annot-wash', 'attached-layer', 'learn-annot-ink', 'textLayer']);
  });

  it('leaves a child that is not one of the layers where it is: nothing goes in front of the canvas wrapper', () => {
    expect(draw(page('loadingIcon', 'canvasWrapper'), ['attached-layer'])).toEqual(['loadingIcon', 'canvasWrapper', 'attached-layer']);
  });
});
