import { describe, expect, it } from 'vitest';
import { INITIAL_PDF, type PdfState } from './readerStore';
import { regionModeStep } from './regionWatch';

const at = (p: Partial<PdfState>): PdfState => ({ ...INITIAL_PDF, ready: true, sized: true, placed: true, pagesCount: 3, scale: 1.2, ...p });

describe('regionModeStep: the reader\'s own zoom or turn ends the region mode, nothing else does (spec 4.2)', () => {
  it('a zoom the reader chose (a number, another preset) or a turn ends it', () => {
    expect(regionModeStep(at({ zoom: 'auto' }), at({ zoom: 1.5, scale: 1.5 }))).toBe('end');
    expect(regionModeStep(at({ zoom: 'auto' }), at({ zoom: 'page-fit', scale: 0.9 }))).toBe('end');
    expect(regionModeStep(at({ rotation: 0 }), at({ rotation: 90 }))).toBe('end');
  });
  it('a fit that follows the stage keeps its preset and only changes the scale: a drag in progress is cancelled, the mode stays', () => {
    expect(regionModeStep(at({ zoom: 'auto', scale: 1.2 }), at({ zoom: 'auto', scale: 1.05 }))).toBe('cancelDrag');
    expect(regionModeStep(at({ zoom: 'page-fit', scale: 0.9 }), at({ zoom: 'page-fit', scale: 0.9 }))).toBe('none');
  });
  it('the saved place applied after the mode turned on (the document just opened) is no choice: the mode stays through the restore', () => {
    // ⌥⌘A as the document opens: the viewer's own start (auto, upright, not placed), then restore() writes the saved zoom and turn with placed.
    const start = at({ placed: false, zoom: 'auto', rotation: 0, scale: 1.2 });
    expect(regionModeStep(start, at({ placed: false, zoom: 'page-fit', rotation: 0, scale: 0.9 }))).not.toBe('end');
    expect(regionModeStep(start, at({ placed: true, zoom: 'page-fit', rotation: 90, scale: 0.9 }))).not.toBe('end');
    // Once placed, the saved zoom is the one a later choice is told from (the positive control).
    expect(regionModeStep(at({ zoom: 'page-fit', scale: 0.9 }), at({ zoom: 'page-width', scale: 1.4 }))).toBe('end');
  });
  it('the document gone ends it', () => {
    expect(regionModeStep(at({}), null)).toBe('end');
  });
});
