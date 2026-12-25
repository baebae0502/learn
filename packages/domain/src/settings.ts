import { z } from 'zod';
import { annotationColorSchema, inkSizeSchema } from './annotations';
import { COMMAND_IDS, IMAGE_BACKGROUNDS, PAGE_COLORS, READER_NAVS, VIDEO_NAVS } from './commands';
import { LearnError } from './errors';
import { COLUMN_WIDTH_MAX, STORED_COLUMN_IDS_MAX, LIBRARY_SORT_COLUMNS } from './library-columns';
import { libraryScopeSchema } from './organize';
import { DEFAULT_TRANSLATION_PREFS, translationPrefsSchema } from './translation';
import { DEFAULT_TUTOR_PREFS, tutorPrefsSchema } from './tutor';
import { isPlaybackRate } from './video';

const storedColumnId = z.string().min(1).max(64);
/**
 * library.columns (spec §3.2). Column ids stay plain strings here: a value written by a later milestone (a column added
 * or dropped) must still read back; the renderer's parseColumnConfig drops the ids it does not know and clamps widths to
 * each column's minimum.
 */
export const columnConfigSchema = z.object({
  visible: z.array(storedColumnId).max(STORED_COLUMN_IDS_MAX),
  order: z.array(storedColumnId).max(STORED_COLUMN_IDS_MAX),
  widths: z.record(storedColumnId, z.number().int().min(0).max(COLUMN_WIDTH_MAX)),
});

const sortSchema = z.object({ column: z.enum(LIBRARY_SORT_COLUMNS), direction: z.enum(['asc', 'desc']) });
/** The most collection ids the sidebar remembers as open: a bound, so a runaway list cannot grow the settings value. */
export const SIDEBAR_EXPANDED_MAX = 2000;

/** What a saved reader tab last showed of its item (R38): the strip names the tab from the first frame, before the library list has come. */
export const SAVED_TAB_TITLE_MAX = 300;
export const savedTabItemSchema = z.object({ title: z.string().max(SAVED_TAB_TITLE_MAX), type: z.enum(['pdf', 'video', 'audio', 'image']) }).strict();
export type SavedTabItem = z.infer<typeof savedTabItemSchema>;

/** What the quick search reads (spec 5.8): the metadata only, or the metadata and the PDFs' body text. */
export const SEARCH_SCOPES = ['metadata', 'fulltext'] as const;
export type SearchScope = (typeof SEARCH_SCOPES)[number];

/** Library-scoped settings (stored in the library DB). */
export const SETTINGS = {
  'library.sort': sortSchema,
  /** The recent view's own sort (spec 3.2): the other views share `library.sort`. */
  'library.sort.recent': sortSchema,
  /** The trash view's own sort (M6 spec 4.3: 삭제한 날짜, newest first, by default). */
  'library.sort.trash': sortSchema,
  /** The scope the table showed last (spec 3.1). A collection that is gone is dropped by the renderer on read, not here. */
  'library.view': libraryScopeSchema,
  /** What the quick search reads (M7c): unset reads as 'metadata', the search before the body was indexed. */
  'library.searchScope': z.enum(SEARCH_SCOPES),
  /** The collections the sidebar tree shows open. Ids of collections that no longer exist are dropped on read (the renderer). */
  'sidebar.expanded': z.array(z.uuid()).max(SIDEBAR_EXPANDED_MAX),
  /** The tag selector's display and order (spec 4.3). */
  'tags.selector': z.object({ show: z.enum(['view', 'all']), sort: z.enum(['name', 'count']) }),
  'library.columns': columnConfigSchema,
  'layout.panes': z.record(z.string(), z.number().int().min(0).max(4000)),
  'ui.lastOpenItemId': z.uuid().nullable(),
  /**
   * The main window's full screen is the video stage's (main writes it as the stage comes and the full screen goes): the window comes
   * back in its display mode after a quit, without the stage, and leaves that full screen once.
   */
  'ui.stageFullScreen': z.boolean(),
  /**
   * The reader tabs open at quit, in order, and the one that was shown (null = the library): the window reopens them. `known` is
   * each tab's last known title and kind (R38), a cache the live item replaces; an older value without it still reads.
   */
  'ui.tabs': z.object({ items: z.array(z.uuid()).max(50), active: z.uuid().nullable(), known: z.record(z.uuid(), savedTabItemSchema).optional() }).strict(),
  /** The commands last run from the ⌘K palette, newest first (spec §4.4): an id that is gone makes the whole value unreadable, and the history starts over. */
  'palette.recent': z.array(z.enum(COMMAND_IDS)).max(20),
  /** The colour of a PDF's pages (spec 8): unset reads as 'auto', the app theme's. */
  'reader.pageColor': z.enum(PAGE_COLORS),
  /** The ground behind a picture (M7c): unset reads as the app theme's light or dark. */
  'reader.imageBackground': z.enum(IMAGE_BACKGROUNDS),
  /** The reader's right panel mode (T1a spec 8.1): unset reads as 'tutor', so a first reader opens on the consent card. */
  'reader.inspectorMode': z.enum(['info', 'tutor']),
  /** What the reader's sidebar lists (spec 4.7): unset reads as the thumbnails. */
  'reader.nav': z.enum(READER_NAVS),
  /** What a video's or an audio's sidebar lists (M8b 6.2), apart from the PDF's so a PDF's thumbnails do not spread: unset reads as the transcript. */
  'video.nav': z.enum(VIDEO_NAVS),
  /** The fingerprint of the library check's list the user was last shown (spec 7.1): the same list never opens the sheet by itself again. */
  'recovery.lastShown': z.string().regex(/^[0-9a-f]{64}$/),
  /**
   * 마지막 백업 (spec 8.2): when and where this library's last backup was made. Main writes it (MAIN_WRITTEN_SETTINGS); the
   * settings window reads it through app.backupInfo, which gives the folder's name only.
   */
  'backup.last': z.object({ at: z.string().min(1).max(64), folder: z.string().min(2).max(4096).startsWith('/') }).strict(),
  /** The video reader's speed, one of PLAYBACK_RATES for every video (spec 4.4): unset reads as 1. */
  'video.playbackRate': z.number().refine(isPlaybackRate),
  /** The video reader's volume for every video: unset reads as 1. */
  'video.volume': z.number().min(0).max(1),
  /** Whether videos play muted: unset reads as false. */
  'video.muted': z.boolean(),
  /** The colour slot (1-8) and the pen size (1-3) of the next annotation, one value for PDFs, memos and cards (M9 3.3): unset reads as 1 and 2. */
  'annotations.color': annotationColorSchema,
  'annotations.inkSize': inkSizeSchema,
} as const;

export type SettingKey = keyof typeof SETTINGS;
export const isSettingKey = (key: string): key is SettingKey => Object.hasOwn(SETTINGS, key);
/**
 * Keys main writes itself (Q-8e): settings.set refuses them from a page. backup.last also names a folder main shows in
 * Finder: a page must not be able to point it anywhere (R4). ui.stageFullScreen set by a page would end the user's own full screen.
 */
export const MAIN_WRITTEN_SETTINGS: ReadonlySet<SettingKey> = new Set<SettingKey>(['recovery.lastShown', 'backup.last', 'ui.stageFullScreen']);

/**
 * What a write may carry beyond what a read accepts. A record has no length of its own: column ids stay open (a later
 * build's columns must read back), so the count of widths is bounded on the way in only — a stored value that has more is
 * still read, and the renderer cleans it.
 */
const WRITE_SCHEMAS: Partial<Record<SettingKey, z.ZodType>> = {
  'library.columns': columnConfigSchema.refine((c) => Object.keys(c.widths).length <= STORED_COLUMN_IDS_MAX, { message: 'too many widths' }),
};

/** Validates a value about to be stored (the write path). */
export function parseSetting(key: string, value: unknown): unknown {
  if (!isSettingKey(key)) throw new LearnError('VALIDATION_FAILED', '알 수 없는 설정 항목입니다.');
  const r = (WRITE_SCHEMAS[key] ?? SETTINGS[key]).safeParse(value);
  if (!r.success) throw new LearnError('VALIDATION_FAILED', '설정 값이 올바르지 않습니다.');
  return r.data;
}

/**
 * Per-device preferences (stored outside the library). Values follow the approved design spec
 * (docs/design/design-spec.md §3.2 rows 24/28/32, §10.6 text size 12–15 pt).
 */
export const prefsFields = {
  theme: z.enum(['system', 'light', 'dark']),
  density: z.enum(['compact', 'regular', 'comfortable']),
  /** UI text size in pt (lists, menus, panels; reader content zooms separately). */
  fontSize: z.union([z.literal(12), z.literal(13), z.literal(14), z.literal(15)]),
  libraryRoot: z.string().min(1).nullable(),
  /** The folder the last backup was made in (spec 8.1; ADR-0007 (a), a device's value): the folder panel opens there. Main's own. */
  backupDir: z.string().min(1).nullable(),
  /** The reader's translation (ADR-0012): consent and languages. The merge is shallow, so a patch carries the whole object. */
  translation: translationPrefsSchema,
  /** The tutor's consent and agent: main writes it (tutor:consent, tutor:chooseAgent); a page cannot set it. */
  tutor: tutorPrefsSchema,
};
export const prefsSchema = z.object({
  theme: prefsFields.theme.default('system'),
  density: prefsFields.density.default('regular'),
  fontSize: prefsFields.fontSize.default(13),
  libraryRoot: prefsFields.libraryRoot.default(null),
  backupDir: prefsFields.backupDir.default(null),
  translation: prefsFields.translation.default(DEFAULT_TRANSLATION_PREFS),
  tutor: prefsFields.tutor.default(DEFAULT_TUTOR_PREFS),
});
export type Prefs = z.infer<typeof prefsSchema>;
/** All defaults: what a window falls back to when reading the prefs failed. */
export const DEFAULT_PREFS: Readonly<Prefs> = Object.freeze(prefsSchema.parse({}));
