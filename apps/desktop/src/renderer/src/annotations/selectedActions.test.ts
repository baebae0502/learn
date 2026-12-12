import { describe, expect, it, vi } from 'vitest';
import { createAnnotateTab } from './annotateTab';
import { deleteCard, deleteIds, deleteSelected, editSelected, recolorSelected } from './selectedActions';
import { ITEM, check, highlight } from './testkit';

function setup(selected: string | null) {
  const rec = highlight({ id: '00000000-0000-4000-8000-0000000000aa', color: 2 });
  const card = check({ id: '00000000-0000-4000-8000-0000000000cc', page: 4 });
  const timed = check({ id: '00000000-0000-4000-8000-0000000000ce', atMs: 7_000 });
  const act = vi.fn();
  const tab = createAnnotateTab();
  tab.getState().patch({ selected, popover: selected });
  return { rec, card, timed, act, tab, annotations: { items: { [ITEM]: { records: new Map([[rec.id, rec]]), cards: [card, timed] } }, act } as never };
}

describe('⌫, Delete and the annotation menu act on the selected annotation (spec 6.6, 5.5)', () => {
  it('deletes it in one undoable step, lets go of the selection and the popover, and says it did', () => {
    const { rec, act, tab, annotations } = setup('00000000-0000-4000-8000-0000000000aa');
    expect(deleteSelected(ITEM, tab, annotations)).toBe(true);
    expect(act).toHaveBeenCalledWith(ITEM, [{ kind: 'delete', id: rec.id }], { when: 'now', undo: true });
    expect(tab.getState()).toMatchObject({ selected: null, popover: null });
  });
  it('does nothing with no selection, or when the selected annotation is gone', () => {
    const none = setup(null);
    expect(deleteSelected(ITEM, none.tab, none.annotations)).toBe(false);
    const gone = setup('00000000-0000-4000-8000-0000000000bb');
    expect(deleteSelected(ITEM, gone.tab, gone.annotations)).toBe(false);
    expect(none.act).not.toHaveBeenCalled();
    expect(gone.act).not.toHaveBeenCalled();
  });
  it('recolours it in one update and keeps it selected; the same colour changes nothing', () => {
    const { rec, act, tab, annotations } = setup('00000000-0000-4000-8000-0000000000aa');
    expect(recolorSelected(ITEM, tab, annotations, 5)).toBe(true);
    expect(act).toHaveBeenCalledWith(ITEM, [{ kind: 'update', id: rec.id, color: 5 }], { when: 'now', undo: true });
    expect(tab.getState().selected).toBe(rec.id);
    act.mockClear();
    expect(recolorSelected(ITEM, tab, annotations, 2)).toBe(false);
    expect(act).not.toHaveBeenCalled();
  });
});

describe('a check question selected: ⌫ and 필기 삭제 delete it in one step (spec 13.8, N40)', () => {
  it('acts one deleteCard that ⌘Z takes back to its page, and lets go of the selection; a highlight selected is deleted as before (the control)', () => {
    const { card, act, tab, annotations } = setup('00000000-0000-4000-8000-0000000000cc');
    expect(deleteSelected(ITEM, tab, annotations)).toBe(true);
    expect(act).toHaveBeenCalledExactlyOnceWith(ITEM, [{ kind: 'deleteCard', id: card.id }], { when: 'now', undo: true, focus: { id: card.id, pageIndex: 4, atMs: null } });
    expect(tab.getState()).toMatchObject({ selected: null, popover: null });
    const control = setup('00000000-0000-4000-8000-0000000000aa');
    expect(deleteSelected(ITEM, control.tab, control.annotations)).toBe(true);
    expect(control.act).toHaveBeenCalledExactlyOnceWith(ITEM, [{ kind: 'delete', id: control.rec.id }], { when: 'now', undo: true });
  });
  it('a time card\'s step goes back to its time; a row\'s ⌫ on a card not selected keeps the selection of another; a card that is gone is no step', () => {
    const { timed, act, tab, annotations } = setup('00000000-0000-4000-8000-0000000000aa');
    expect(deleteCard(ITEM, tab, annotations, timed.id)).toBe(true);
    expect(act).toHaveBeenCalledExactlyOnceWith(ITEM, [{ kind: 'deleteCard', id: timed.id }], { when: 'now', undo: true, focus: { id: timed.id, pageIndex: null, atMs: 7_000 } });
    expect(tab.getState().selected).toBe('00000000-0000-4000-8000-0000000000aa');
    act.mockClear();
    expect(deleteCard(ITEM, tab, annotations, '00000000-0000-4000-8000-0000000000ff')).toBe(false);
    expect(act).not.toHaveBeenCalled();
  });
});

describe('노트 편집 opens the pop-over of the selected annotation with the note field wanted (spec 6.5)', () => {
  it('a highlight is edited; a pen stroke has no note to edit; none selected does nothing', () => {
    const { tab, annotations } = setup('00000000-0000-4000-8000-0000000000aa');
    tab.getState().patch({ popover: null });
    expect(editSelected(ITEM, tab, annotations)).toBe(true);
    expect(tab.getState()).toMatchObject({ popover: '00000000-0000-4000-8000-0000000000aa', popoverFocus: true });
    const none = setup(null);
    expect(editSelected(ITEM, none.tab, none.annotations)).toBe(false);
    const ink = setup('00000000-0000-4000-8000-0000000000aa');
    ink.tab.getState().patch({ popover: null });
    const strokes = { items: { [ITEM]: { records: new Map([[ink.rec.id, { ...ink.rec, type: 'ink' }]]) } }, act: ink.act } as never;
    expect(editSelected(ITEM, ink.tab, strokes)).toBe(false);
    expect(ink.tab.getState().popover).toBeNull();
  });
});

describe('⌫ on a draft note that was never saved drops it and sends nothing', () => {
  it('clears the draft, the selection and the pop-over; no delete is acted', () => {
    const { act, tab, annotations } = setup('00000000-0000-4000-8000-0000000000dd');
    tab.getState().patch({ draft: { ...highlight({ id: '00000000-0000-4000-8000-0000000000dd' }), type: 'note', body: { text: '' } } as never });
    expect(deleteSelected(ITEM, tab, annotations)).toBe(true);
    expect(tab.getState()).toMatchObject({ draft: null, selected: null, popover: null });
    expect(act).not.toHaveBeenCalled();
  });
});

describe('a pen row of the notes pane selects its page\'s strokes together (N9b)', () => {
  const A = '00000000-0000-4000-8000-0000000000a1';
  const B = '00000000-0000-4000-8000-0000000000a2';
  function strokes(color: 1 | 2 = 1) {
    const ink = (id: string, c: 1 | 2) => ({ ...highlight({ id, color: c }), type: 'ink', body: { size: 2, points: [0, 0, 1, 1] } }) as never;
    const act = vi.fn();
    const tab = createAnnotateTab();
    tab.getState().patch({ selected: A, group: [A, B] });
    return { act, tab, annotations: { items: { [ITEM]: { records: new Map([[A, ink(A, color)], [B, ink(B, 2)]]) } }, act } as never };
  }
  it('⌫ deletes every stroke in one undo step', () => {
    const { act, tab, annotations } = strokes();
    expect(deleteSelected(ITEM, tab, annotations)).toBe(true);
    expect(act).toHaveBeenCalledExactlyOnceWith(ITEM, [{ kind: 'delete', id: A }, { kind: 'delete', id: B }], { when: 'now', undo: true });
    expect(tab.getState()).toMatchObject({ selected: null, group: null });
  });
  it('a colour recolours the strokes that have another, in one step', () => {
    const { act, tab, annotations } = strokes();
    expect(recolorSelected(ITEM, tab, annotations, 2)).toBe(true);
    expect(act).toHaveBeenCalledExactlyOnceWith(ITEM, [{ kind: 'update', id: A, color: 2 }], { when: 'now', undo: true });
    expect(tab.getState().selected).toBe(A);
  });
  it('a stroke selected on the page alone is one stroke', () => {
    const { act, tab, annotations } = strokes();
    tab.getState().patch({ selected: B });
    deleteSelected(ITEM, tab, annotations);
    expect(act).toHaveBeenCalledExactlyOnceWith(ITEM, [{ kind: 'delete', id: B }], { when: 'now', undo: true });
  });
});

describe('deleteIds: the notes pane\'s ⌫ on a row', () => {
  it('deletes the live ones in one undo step and lets go of a selection or a pop-over among them', () => {
    const { rec, act, tab, annotations } = setup(null);
    tab.getState().patch({ popover: rec.id });
    expect(deleteIds(ITEM, tab, annotations, [rec.id, '00000000-0000-4000-8000-0000000000ee'])).toBe(true);
    expect(act).toHaveBeenCalledExactlyOnceWith(ITEM, [{ kind: 'delete', id: rec.id }], { when: 'now', undo: true });
    expect(tab.getState()).toMatchObject({ selected: null, popover: null });
  });
  it('keeps the selection of another annotation, and does nothing for ids that are gone', () => {
    const { rec, act, tab, annotations } = setup('00000000-0000-4000-8000-0000000000bb');
    expect(deleteIds(ITEM, tab, annotations, ['00000000-0000-4000-8000-0000000000ee'])).toBe(false);
    expect(act).not.toHaveBeenCalled();
    deleteIds(ITEM, tab, annotations, [rec.id]);
    expect(tab.getState().selected).toBe('00000000-0000-4000-8000-0000000000bb');
  });
});
