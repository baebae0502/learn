import { describe, expect, it, vi } from 'vitest';
import { createAnnotateTab } from './annotateTab';
import { deleteSelected, recolorSelected } from './selectedActions';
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
