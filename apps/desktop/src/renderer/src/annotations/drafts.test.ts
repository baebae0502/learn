import { describe, expect, it } from 'vitest';
import { draftStep } from './drafts';

describe('draftStep (N14): a note that is empty is never saved', () => {
  it('the first text that is not empty makes the note; text still empty makes nothing', () => {
    expect(draftStep({ id: 'a', saved: false, text: '' }, { kind: 'text', text: '증폭' })).toEqual({ op: 'create', text: '증폭' });
    expect(draftStep({ id: 'a', saved: false, text: '' }, { kind: 'text', text: '' })).toEqual({ op: null, text: '' });
    expect(draftStep({ id: 'a', saved: false, text: '' }, { kind: 'text', text: ' \n ' })).toEqual({ op: null, text: ' \n ' });
  });
  it('text on a note that is saved is an update; emptied while the pop-over is open waits for the close (a note has no empty text)', () => {
    expect(draftStep({ id: 'a', saved: true, text: '가' }, { kind: 'text', text: '가나' })).toEqual({ op: 'update', text: '가나' });
    expect(draftStep({ id: 'a', saved: true, text: '가' }, { kind: 'text', text: '' })).toEqual({ op: null, text: '' });
  });
  it('closing an empty draft does nothing; closing a saved note that was emptied deletes it; closing with text leaves it', () => {
    expect(draftStep({ id: 'a', saved: false, text: '' }, { kind: 'close' })).toEqual({ op: null, text: '' });
    expect(draftStep({ id: 'a', saved: true, text: '' }, { kind: 'close' })).toEqual({ op: 'delete', text: '' });
    expect(draftStep({ id: 'a', saved: true, text: '  ' }, { kind: 'close' })).toEqual({ op: 'delete', text: '  ' });
    expect(draftStep({ id: 'a', saved: true, text: '가' }, { kind: 'close' })).toEqual({ op: null, text: '가' });
    expect(draftStep({ id: 'a', saved: false, text: '가' }, { kind: 'close' })).toEqual({ op: null, text: '가' });
  });
});
