import { describe, expect, it } from 'vitest';
import { pointQuad } from '@learn/domain';
import { noteDraft, visibleCentre } from './notePoint';

describe('noteDraft: a note on one point of a page, in memory only', () => {
  it('is a region anchor of one flat quad at the point, an empty text, the colour given, version 0', () => {
    const r = noteDraft({ itemId: 'i', revisionId: 'r', pageIndex: 3, x: 120.5, y: 300, color: 5, id: 'n', now: '2026-12-08T00:00:00.000Z' });
    expect(r).toMatchObject({ id: 'n', itemId: 'i', type: 'note', color: 5, version: 0, body: { text: '' }, anchorId: '', originMessageId: null, image: null });
    expect(r.anchor).toEqual({ kind: 'pdf', revisionId: 'r', precision: 'region', pageIndex: 3, quads: [pointQuad(120.5, 300)], coordinateSpace: 'pdf-user-space' });
  });
});

describe('visibleCentre: ↩ puts the note at the middle of the visible part of the page at the stage\'s middle', () => {
  const view = { left: 0, top: 100, right: 800, bottom: 700 };
  it('a page that holds the stage\'s middle: the centre of what the stage shows of it', () => {
    const pages = [{ pageIndex: 0, box: { left: 100, top: -200, width: 600, height: 700 } }, { pageIndex: 1, box: { left: 100, top: 520, width: 600, height: 700 } }];
    // page 0 shows y 100..500 of the stage, page 1 starts at 520 (the middle 400 is on page 0)
    expect(visibleCentre(pages, view)).toEqual({ pageIndex: 0, x: 300, y: 500 });
  });
  it('no page at the middle: the page with the most of it shown', () => {
    const pages = [{ pageIndex: 4, box: { left: 100, top: 100, width: 600, height: 50 } }, { pageIndex: 5, box: { left: 100, top: 600, width: 600, height: 500 } }];
    expect(visibleCentre(pages, view)).toEqual({ pageIndex: 5, x: 300, y: 50 });
  });
  it('null when no page is in view', () => {
    expect(visibleCentre([], view)).toBeNull();
    expect(visibleCentre([{ pageIndex: 0, box: { left: 0, top: 800, width: 100, height: 100 } }], view)).toBeNull();
  });
});
