import { describe, expect, it } from 'vitest';
import type { SaveState } from './annotationStore';
import { SAVING_SHOWN_AFTER_MS, chipDelay, chipView, saveFailureCause } from './saveView';

const base: SaveState = { state: 'idle', since: 1000, savedAt: null, code: null, unsaved: 0, refused: 0, touched: true };
const at = (o: Partial<SaveState>): SaveState => ({ ...base, ...o });

describe('saveFailureCause (spec 17: three sentences, P-4)', () => {
  it('names the full disk and the read-only place, and calls anything else other', () => {
    expect(saveFailureCause('DISK_FULL')).toBe('diskFull');
    expect(saveFailureCause('PERMISSION_DENIED')).toBe('readOnly');
    expect(saveFailureCause('INTERNAL')).toBe('other');
    expect(saveFailureCause('VALIDATION_FAILED')).toBe('other');
    expect(saveFailureCause(null)).toBe('other');
  });
});

describe('chipView (spec 7.7, N19)', () => {
  it('stands nowhere until something is changed in this tab, whatever the state', () => {
    expect(chipView(at({ touched: false }), 5000)).toEqual({ kind: 'none' });
    expect(chipView(at({ touched: false, state: 'saving', since: 0 }), 5000)).toEqual({ kind: 'none' });
    expect(chipView(at({ touched: false, state: 'failed', code: 'DISK_FULL' }), 5000)).toEqual({ kind: 'none' });
  });
  it('a save that has lasted 300 ms is shown as saving, not before: 299 is still saved, 300 is saving', () => {
    const s = at({ state: 'saving', since: 1000, savedAt: '2026-12-01T03:12:00.000Z' });
    expect(SAVING_SHOWN_AFTER_MS).toBe(300);
    expect(chipView(s, 1299)).toEqual({ kind: 'saved', at: '2026-12-01T03:12:00.000Z' });
    expect(chipView(s, 1300)).toEqual({ kind: 'saving' });
    expect(chipView(s, 9000)).toEqual({ kind: 'saving' });
  });
  it('the first save of the tab, quicker than 300 ms, has nothing to say yet (no flicker, no empty saved)', () => {
    expect(chipView(at({ state: 'saving', since: 1000 }), 1100)).toEqual({ kind: 'none' });
    expect(chipView(at({ state: 'saving', since: 1000 }), 1300)).toEqual({ kind: 'saving' });
  });
  it('saved says when; a change waiting to be sent keeps saying so until the send is 300 ms long', () => {
    expect(chipView(at({ state: 'saved', savedAt: 'T' }), 1)).toEqual({ kind: 'saved', at: 'T' });
    expect(chipView(at({ state: 'saved', savedAt: 'T', unsaved: 2 }), 1)).toEqual({ kind: 'saved', at: 'T' });
  });
  it('touched but still idle (the first change is waiting for its 500 ms) shows nothing', () => {
    expect(chipView(at({ state: 'idle', unsaved: 1 }), 2000)).toEqual({ kind: 'none' });
  });
  it('failed carries the cause and shows at once, with no threshold', () => {
    expect(chipView(at({ state: 'failed', code: 'DISK_FULL', since: 1000 }), 1001)).toEqual({ kind: 'failed', cause: 'diskFull' });
    expect(chipView(at({ state: 'failed', code: 'PERMISSION_DENIED' }), 2000)).toEqual({ kind: 'failed', cause: 'readOnly' });
    expect(chipView(at({ state: 'failed', code: null }), 2000)).toEqual({ kind: 'failed', cause: 'other' });
  });
  it('a change main refused for good (final review I2) shows failed with its own cause, whatever the later saves do; a failure that may pass names its own', () => {
    expect(chipView(at({ state: 'saved', savedAt: 'T', refused: 1, unsaved: 1 }), 5000)).toEqual({ kind: 'failed', cause: 'refused' });
    expect(chipView(at({ state: 'idle', refused: 2, unsaved: 2 }), 5000)).toEqual({ kind: 'failed', cause: 'refused' });
    expect(chipView(at({ state: 'saving', since: 0, refused: 1, unsaved: 3 }), 5000)).toEqual({ kind: 'failed', cause: 'refused' });
    expect(chipView(at({ state: 'failed', code: 'DISK_FULL', refused: 1, unsaved: 2 }), 5000)).toEqual({ kind: 'failed', cause: 'diskFull' });
  });
  it('on a tab whose item is in the trash only a failure stands, and its cause is the trash', () => {
    expect(chipView(at({ state: 'saved', savedAt: 'T' }), 5000, 'trashed')).toEqual({ kind: 'none' });
    expect(chipView(at({ state: 'saving', since: 0, unsaved: 1 }), 5000, 'trashed')).toEqual({ kind: 'none' });
    expect(chipView(at({ state: 'idle', refused: 1, unsaved: 1 }), 5000, 'trashed')).toEqual({ kind: 'failed', cause: 'trashed' });
    expect(chipView(at({ state: 'failed', code: 'DISK_FULL', unsaved: 1 }), 5000, 'trashed')).toEqual({ kind: 'failed', cause: 'trashed' });
    expect(chipView(at({ touched: false, refused: 1, unsaved: 1 }), 5000, 'trashed')).toEqual({ kind: 'none' });
  });
  it('an item reset by a version conflict (idle, nothing unsaved, touched) stands on its last saved time if it has one', () => {
    expect(chipView(at({ state: 'idle', savedAt: 'T' }), 5000)).toEqual({ kind: 'saved', at: 'T' });
  });
});

describe('chipDelay: when the view next changes by itself', () => {
  it('is the rest of the 300 ms while a save is young, else null', () => {
    expect(chipDelay(at({ state: 'saving', since: 1000 }), 1100)).toBe(200);
    expect(chipDelay(at({ state: 'saving', since: 1000 }), 1300)).toBeNull();
    expect(chipDelay(at({ state: 'saved', since: 1000 }), 1100)).toBeNull();
    expect(chipDelay(at({ state: 'saving', since: 1000, touched: false }), 1100)).toBeNull();
  });
});
