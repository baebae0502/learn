import { describe, expect, it } from 'vitest';
import { popoverRefresh } from './popoverRefresh';

const base = { field: '가나', sent: '가나', known: '가나', focused: false };

describe('the pop-over\'s note field when its record changes underneath (Task 13 carry; another window or an undo)', () => {
  it('nothing changed in the store: nothing to do', () => {
    expect(popoverRefresh({ ...base, stored: '가나' })).toEqual({ kind: 'none' });
  });
  it('the field is not being edited: it takes the newer text', () => {
    expect(popoverRefresh({ ...base, stored: '가나다' })).toEqual({ kind: 'adopt', text: '가나다' });
    expect(popoverRefresh({ ...base, stored: '' })).toEqual({ kind: 'adopt', text: '' });
  });
  it('the field has the focus: the draft stays and the newer text is a notice', () => {
    expect(popoverRefresh({ ...base, focused: true, stored: '가나다' })).toEqual({ kind: 'notice', text: '가나다' });
  });
  it('the field holds text not yet handed to the store (a syllable in flight): the draft stays, even unfocused', () => {
    expect(popoverRefresh({ ...base, field: '가나닭', stored: '가나다' })).toEqual({ kind: 'notice', text: '가나다' });
  });
  it('the store only echoes what this pop-over sent (its own debounced save): nothing, even while typing', () => {
    expect(popoverRefresh({ field: '가나다', sent: '가나다', known: '가나', focused: true, stored: '가나다' })).toEqual({ kind: 'none' });
    expect(popoverRefresh({ field: '가나다라', sent: '가나다', known: '가나', focused: true, stored: '가나다' })).toEqual({ kind: 'none' });
  });
  it('a store text equal to the field is no news, and one already seen is not news again', () => {
    expect(popoverRefresh({ ...base, field: 'x', sent: 'y', stored: 'x' })).toEqual({ kind: 'none' });
    expect(popoverRefresh({ ...base, known: '가나다', focused: true, stored: '가나다' })).toEqual({ kind: 'none' });
  });
});
