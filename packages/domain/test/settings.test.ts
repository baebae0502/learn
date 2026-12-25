import { describe, expect, it } from 'vitest';
import { LearnError } from '../src/errors';
import { DEFAULT_TUTOR_PREFS } from '../src/tutor';
import { DEFAULT_PREFS, MAIN_WRITTEN_SETTINGS, SAVED_TAB_TITLE_MAX, SEARCH_SCOPES, parseSetting, prefsSchema } from '../src/settings';
import { newId } from '../src/ids';

const code = (fn: () => unknown): string | undefined => {
  try { fn(); } catch (e) { return e instanceof LearnError ? e.code : 'other'; }
  return undefined;
};

describe('settings registry', () => {
  it('accepts valid values', () => {
    expect(parseSetting('library.sort', { column: 'title', direction: 'asc' })).toEqual({ column: 'title', direction: 'asc' });
    expect(parseSetting('layout.panes', { sidebar: 240 })).toEqual({ sidebar: 240 });
    expect(parseSetting('ui.lastOpenItemId', null)).toBeNull();
    const id = newId();
    expect(parseSetting('ui.lastOpenItemId', id)).toBe(id);
  });
  it('rejects unregistered keys and bad values with VALIDATION_FAILED', () => {
    expect(code(() => parseSetting('nope', 1))).toBe('VALIDATION_FAILED');
    expect(code(() => parseSetting('library.sort', { column: 'title', direction: 'up' }))).toBe('VALIDATION_FAILED');
    expect(code(() => parseSetting('layout.panes', { sidebar: 5000 }))).toBe('VALIDATION_FAILED');
    expect(code(() => parseSetting('ui.lastOpenItemId', 'not-a-uuid'))).toBe('VALIDATION_FAILED');
    expect(code(() => parseSetting('toString', 1))).toBe('VALIDATION_FAILED');
  });
});

describe('ui.stageFullScreen', () => {
  it('is a yes or no that main alone writes', () => {
    for (const v of [true, false]) expect(parseSetting('ui.stageFullScreen', v)).toBe(v);
    for (const v of ['true', 1, null]) expect(code(() => parseSetting('ui.stageFullScreen', v))).toBe('VALIDATION_FAILED');
    expect(MAIN_WRITTEN_SETTINGS.has('ui.stageFullScreen')).toBe(true);
  });
});

describe('reader.imageBackground', () => {
  it('takes the three backgrounds and nothing else', () => {
    for (const v of ['light', 'dark', 'checker']) expect(parseSetting('reader.imageBackground', v)).toBe(v);
    for (const v of ['auto', 'sepia', '', 1, null]) expect(code(() => parseSetting('reader.imageBackground', v))).toBe('VALIDATION_FAILED');
  });
});

describe('reader.inspectorMode', () => {
  it('takes the two modes of the reader\'s right panel and nothing else', () => {
    for (const v of ['info', 'tutor']) expect(parseSetting('reader.inspectorMode', v)).toBe(v);
    for (const v of ['library', 'sessions', '', 1, null]) expect(code(() => parseSetting('reader.inspectorMode', v))).toBe('VALIDATION_FAILED');
  });
});

describe('library.searchScope', () => {
  it('takes the two scopes of the quick search and nothing else', () => {
    expect(SEARCH_SCOPES).toEqual(['metadata', 'fulltext']);
    for (const v of SEARCH_SCOPES) expect(parseSetting('library.searchScope', v)).toBe(v);
    for (const v of ['body', 'all', '', 1, null, ['fulltext']]) expect(code(() => parseSetting('library.searchScope', v))).toBe('VALIDATION_FAILED');
  });
});

describe('ui.tabs', () => {
  it('accepts a list with an active tab or none, and rejects more than fifty and unknown keys', () => {
    const ids = Array.from({ length: 50 }, () => newId());
    expect(parseSetting('ui.tabs', { items: ids, active: ids[0]! })).toEqual({ items: ids, active: ids[0] });
    expect(parseSetting('ui.tabs', { items: [], active: null })).toEqual({ items: [], active: null });
    expect(code(() => parseSetting('ui.tabs', { items: [...ids, newId()], active: null }))).toBe('VALIDATION_FAILED');
    expect(code(() => parseSetting('ui.tabs', { items: [], active: null, extra: 1 }))).toBe('VALIDATION_FAILED');
    expect(code(() => parseSetting('ui.tabs', { items: ['x'], active: null }))).toBe('VALIDATION_FAILED');
  });

  it('carries each tab\'s last known title and kind (R38): an older value without them still reads, a new one round-trips, and they are bounded', () => {
    const [a, b] = [newId(), newId()] as [string, string];
    // The value written before `known` existed.
    expect(parseSetting('ui.tabs', { items: [a, b], active: a })).toEqual({ items: [a, b], active: a });
    const known = { [a]: { title: 'Attention Is All You Need', type: 'pdf' }, [b]: { title: '', type: 'video' } };
    expect(parseSetting('ui.tabs', { items: [a, b], active: b, known })).toEqual({ items: [a, b], active: b, known });
    const audio = { [a]: { title: '녹음', type: 'audio' } };
    expect(parseSetting('ui.tabs', { items: [a], active: a, known: audio })).toEqual({ items: [a], active: a, known: audio });
    const longest = parseSetting('ui.tabs', { items: [a], active: a, known: { [a]: { title: 'x'.repeat(SAVED_TAB_TITLE_MAX), type: 'pdf' } } }) as { known: Record<string, { title: string }> };
    expect(longest.known[a]!.title).toHaveLength(SAVED_TAB_TITLE_MAX);
    expect(code(() => parseSetting('ui.tabs', { items: [a], active: a, known: { [a]: { title: 'x'.repeat(SAVED_TAB_TITLE_MAX + 1), type: 'pdf' } } }))).toBe('VALIDATION_FAILED');
    expect(code(() => parseSetting('ui.tabs', { items: [a], active: a, known: { [a]: { title: 't', type: 'epub' } } }))).toBe('VALIDATION_FAILED');
    expect(code(() => parseSetting('ui.tabs', { items: [a], active: a, known: { [a]: { title: 't', type: 'pdf', extra: 1 } } }))).toBe('VALIDATION_FAILED');
    expect(code(() => parseSetting('ui.tabs', { items: [a], active: a, known: { notAnId: { title: 't', type: 'pdf' } } }))).toBe('VALIDATION_FAILED');
  });
});

describe('prefs', () => {
  it('has defaults', () => {
    expect(prefsSchema.parse({})).toEqual({ theme: 'system', density: 'regular', fontSize: 13, libraryRoot: null, backupDir: null, translation: { enabled: null, autoOnSelect: true, from: 'auto', to: 'ko' }, tutor: { consent: null, agent: null } });
    // What a window shows when reading prefs failed (renderer Boot falls back to it).
    expect(DEFAULT_PREFS).toEqual(prefsSchema.parse({}));
    expect(Object.isFrozen(DEFAULT_PREFS)).toBe(true);
  });
  it('rejects invalid values', () => {
    expect(prefsSchema.safeParse({ theme: 'neon' }).success).toBe(false);
    expect(prefsSchema.safeParse({ libraryRoot: '' }).success).toBe(false);
  });
});

import { prefsPatchInput, prefsSetInput } from '../src/ipc';

describe('prefs patch input', () => {
  it('keeps omitted keys omitted', () => {
    expect(prefsSetInput.parse({ theme: 'dark' })).toEqual({ theme: 'dark' });
    expect(prefsSetInput.parse({})).toEqual({});
  });
  it('rejects unknown keys and bad values', () => {
    expect(prefsSetInput.safeParse({ nope: 1 }).success).toBe(false);
    expect(prefsSetInput.safeParse({ theme: 'neon' }).success).toBe(false);
  });
  it('full prefs schema still defaults', () => {
    expect(prefsSchema.parse({})).toEqual({ theme: 'system', density: 'regular', fontSize: 13, libraryRoot: null, backupDir: null, translation: { enabled: null, autoOnSelect: true, from: 'auto', to: 'ko' }, tutor: { consent: null, agent: null } });
  });
});

describe('prefs values follow the design spec', () => {
  it('accepts the three densities and the four text sizes only', () => {
    for (const density of ['compact', 'regular', 'comfortable'] as const) expect(prefsSetInput.parse({ density })).toEqual({ density });
    for (const fontSize of [12, 13, 14, 15] as const) expect(prefsSetInput.parse({ fontSize })).toEqual({ fontSize });
    expect(prefsSetInput.safeParse({ density: 'cozy' }).success).toBe(false);
    expect(prefsSetInput.safeParse({ fontSize: 16 }).success).toBe(false);
  });
});

describe('prefs inputs (R4)', () => {
  it('the renderer cannot set libraryRoot; main can', () => {
    expect(prefsSetInput.safeParse({ libraryRoot: '/tmp/lib' }).success).toBe(false);
    expect(prefsSetInput.parse({ fontSize: 14, density: 'compact' })).toEqual({ fontSize: 14, density: 'compact' });
    expect(prefsPatchInput.parse({ libraryRoot: '/tmp/lib' })).toEqual({ libraryRoot: '/tmp/lib' });
  });
});

describe('library table settings (M4 spec 3.1, 3.2)', () => {
  it('library.sort takes the new sort columns', () => {
    for (const column of ['updatedAt', 'storageMode', 'size', 'originalName'] as const) {
      expect(parseSetting('library.sort', { column, direction: 'desc' })).toEqual({ column, direction: 'desc' });
    }
  });
  it('library.columns keeps ids it does not know (a later milestone adds or drops columns) and bounds the widths', () => {
    const later = { visible: ['title', 'tags'], order: ['title', 'tags', 'year'], widths: { tags: 120, year: 70 } };
    expect(parseSetting('library.columns', later)).toEqual(later);
    expect(code(() => parseSetting('library.columns', { visible: ['title'], order: [], widths: { year: 1201 } }))).toBe('VALIDATION_FAILED');
    expect(code(() => parseSetting('library.columns', { visible: ['title'], order: [], widths: { year: 70.5 } }))).toBe('VALIDATION_FAILED');
    expect(code(() => parseSetting('library.columns', { visible: ['title'], order: [] }))).toBe('VALIDATION_FAILED');
    expect(code(() => parseSetting('library.columns', { visible: 'title', order: [], widths: {} }))).toBe('VALIDATION_FAILED');
  });
  it('library.columns bounds how many ids it stores: 64 of each, a 65th width is refused', () => {
    const ids = Array.from({ length: 64 }, (_, i) => `later-${i}`);
    const widths = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`later-${i}`, 100]));
    expect(parseSetting('library.columns', { visible: ['title'], order: ids, widths: widths(64) })).toEqual({ visible: ['title'], order: ids, widths: widths(64) });
    expect(code(() => parseSetting('library.columns', { visible: ['title'], order: [], widths: widths(65) }))).toBe('VALIDATION_FAILED');
    expect(code(() => parseSetting('library.columns', { visible: ['title'], order: [...ids, 'one-more'], widths: {} }))).toBe('VALIDATION_FAILED');
  });
  it('keeps the palette history as known command ids, twenty at most (palette.recent, spec §4.4)', () => {
    expect(parseSetting('palette.recent', ['app.settings', 'view.textBigger'])).toEqual(['app.settings', 'view.textBigger']);
    expect(parseSetting('palette.recent', [])).toEqual([]);
    expect(code(() => parseSetting('palette.recent', ['app.nope']))).toBe('VALIDATION_FAILED');
    expect(code(() => parseSetting('palette.recent', 'app.settings'))).toBe('VALIDATION_FAILED');
    expect(code(() => parseSetting('palette.recent', Array.from({ length: 21 }, () => 'app.settings')))).toBe('VALIDATION_FAILED');
  });
});

describe('prefs.tutor', () => {
  it('defaults to no consent and no agent, and only main may write it', () => {
    expect(prefsSchema.parse({}).tutor).toEqual({ consent: null, agent: null });
    expect(prefsSetInput.safeParse({ tutor: DEFAULT_TUTOR_PREFS }).success).toBe(false);
    expect(prefsSetInput.safeParse({ theme: 'dark' }).success).toBe(true);
    expect(prefsPatchInput.safeParse({ tutor: DEFAULT_TUTOR_PREFS }).success).toBe(true);
  });
  it('refuses another consent version', () => {
    expect(prefsPatchInput.safeParse({ tutor: { consent: { version: 2, at: '2026-11-10T00:00:00.000Z' }, agent: null } }).success).toBe(false);
  });
});

describe('video.nav', () => {
  it('takes the transcript and the sessions, and not the PDF outline', () => {
    for (const v of ['transcript', 'memos', 'sessions']) expect(parseSetting('video.nav', v)).toBe(v);
    for (const v of ['outline', 'thumbnails', '', 1, null]) expect(code(() => parseSetting('video.nav', v))).toBe('VALIDATION_FAILED');
  });
});
