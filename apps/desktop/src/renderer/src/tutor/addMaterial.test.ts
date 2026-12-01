import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', async (original) => ({ ...(await original<typeof import('../api')>()), api: () => ({}) }));

const { addMaterial } = await import('./addMaterial');
const { readerScopes } = await import('../viewers/readerScope');
const { draftKey } = await import('./tutorStore');

const ITEM = '4d4d4d4d-1e2f-4a3b-8c4d-5e6f708192a3';
const scope = readerScopes.get(ITEM);
const tab = () => scope.tutor.getState();

/** A text area the way the page has it: setRangeText moves the caret to the end of what went in, and the input event is heard. */
function textArea(value: string, caret: number, o: { readOnly?: boolean; disabled?: boolean; maxLength?: number } = {}) {
  const heard = vi.fn();
  const el = {
    value, selectionEnd: caret as number | null, readOnly: o.readOnly ?? false, disabled: o.disabled ?? false, maxLength: o.maxLength ?? 8000,
    focus: vi.fn(),
    setRangeText(text: string, start: number, end: number) {
      el.value = el.value.slice(0, start) + text + el.value.slice(end);
      el.selectionEnd = start + text.length;
    },
    dispatchEvent: (e: Event) => (heard(e.type), true),
  };
  return { el, heard };
}

beforeEach(() => {
  tab().setConversation(null);
  tab().setPickerOpen(false);
  tab().setDraft(draftKey(null, ITEM), '');
});

describe('자료 더하기… (spec 5.1)', () => {
  it('shows the tutor, puts an @ at the caret with a space first after a letter, focuses the text and asks for the picker', () => {
    const show = vi.fn();
    const { el, heard } = textArea('질문 하나', 5);
    addMaterial(scope, el, show);
    expect(show).toHaveBeenCalledTimes(1);
    expect(el.value).toBe('질문 하나 @');
    expect(el.focus).toHaveBeenCalled();
    expect(heard).toHaveBeenCalledWith('input');
    expect(tab().pickerOpen).toBe(true);
  });
  it('puts the bare @ in after a space and inside the text at the caret', () => {
    const a = textArea('질문 ', 3);
    addMaterial(scope, a.el, vi.fn());
    expect(a.el.value).toBe('질문 @');
    const b = textArea('앞 뒤', 1);
    addMaterial(scope, b.el, vi.fn());
    expect(b.el.value).toBe('앞 @ 뒤');
  });
  it('a composer that takes no text (a question on its way, a disabled one) gets nothing and no picker', () => {
    for (const o of [{ readOnly: true }, { disabled: true }]) {
      const { el, heard } = textArea('질문', 2, o);
      addMaterial(scope, el, vi.fn());
      expect(el.value).toBe('질문');
      expect(heard).not.toHaveBeenCalled();
      expect(tab().pickerOpen).toBe(false);
    }
  });
  it('with the text area not drawn yet, the @ goes to the end of the draft and the focus is asked for', () => {
    const key = draftKey(null, ITEM);
    tab().setDraft(key, '질문');
    const focus = tab().composerFocus;
    addMaterial(scope, null, vi.fn());
    expect(tab().drafts[key]).toBe('질문 @');
    expect(tab().composerFocus).toBe(focus + 1);
    expect(tab().pickerOpen).toBe(true);
  });
  it('puts nothing in where it would go over the text area\'s maxLength, and asks for no picker (positive control: room for the bare @ takes it)', () => {
    const room = textArea(`${'가'.repeat(7998)} `, 7999);
    addMaterial(scope, room.el, vi.fn());
    expect(room.el.value).toBe(`${'가'.repeat(7998)} @`);
    expect(room.el.value).toHaveLength(8000);
    expect(tab().pickerOpen).toBe(true);
    tab().setPickerOpen(false);
    const full = textArea('가'.repeat(8000), 8000);
    addMaterial(scope, full.el, vi.fn());
    expect(full.el.value).toBe('가'.repeat(8000));
    expect(full.heard).not.toHaveBeenCalled();
    expect(tab().pickerOpen).toBe(false);
  });
  it('the draft fallback keeps the limit too', () => {
    const key = draftKey(null, ITEM);
    tab().setDraft(key, '가'.repeat(8000));
    addMaterial(scope, null, vi.fn());
    expect(tab().drafts[key]).toBe('가'.repeat(8000));
    expect(tab().pickerOpen).toBe(false);
  });
});
