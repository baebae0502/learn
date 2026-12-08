import { describe, expect, it, vi } from 'vitest';
import { createAnnotateTab } from './annotateTab';
import { deleteSelected, editSelected, recolorSelected } from './selectedActions';
import { ITEM, highlight } from './testkit';

function setup(selected: string | null) {
  const rec = highlight({ id: '00000000-0000-4000-8000-0000000000aa', color: 2 });
  const act = vi.fn();
  const tab = createAnnotateTab();
  tab.getState().patch({ selected, popover: selected });
  return { rec, act, tab, annotations: { items: { [ITEM]: { records: new Map([[rec.id, rec]]) } }, act } as never };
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
