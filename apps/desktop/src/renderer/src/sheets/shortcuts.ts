import { COMMANDS, NO_LIBRARY_VIEW, acceleratorKeys, acceleratorLabel, commandById, commandLabel, isCommandAvailable, keySpecKeys, tagSlot, type CommandContextState, type CommandId } from '@learn/domain';
import { t } from '../strings';

export interface ShortcutRow {
  label: string;
  keys: string[];
  /** Read by screen readers instead of the decorative keycaps. */
  spoken: string;
  /** The keys are alternatives (↑ or ↓), drawn apart; otherwise they are one chord (⌘ K). */
  alternatives?: true;
  /** Not a registry command: a system item the menu bar carries (전체 화면). */
  system?: true;
  /** A pair line of the design-spec 7.4 table ("A / B"): the second chord, drawn after a slash; `keys` is the first. */
  pairKeys?: string[];
  /** The chords after the second of a line that names three ("⌘+ / ⌘− / ⌘0"), each drawn after a slash. */
  moreKeys?: string[][];
}
export interface ShortcutGroup {
  title: string;
  rows: ShortcutRow[];
}

/**
 * Groups by a command's first context; the selected item's commands follow the library's (design-spec 7.4 ⇧⌘R). 정리 holds
 * the collection and tag commands whatever their context (M5 spec 9.3), then the colour keys.
 */
const ORDER = ['app', 'library', 'item', 'organize', 'tabs', 'viewer', 'video'] as const;
const groupOf = (c: (typeof COMMANDS)[number], view?: 'library' | 'viewer'): (typeof ORDER)[number] =>
  /^(collection|tags?)\./.test(c.id)
    ? 'organize'
    : c.id.startsWith('tab.')
      ? 'tabs'
      : // A key the library and the reader share (named by the view: stateLabels.view) is listed once, under the view the sheet was opened from.
      view === 'viewer' && c.stateLabels?.view
      ? 'viewer'
      : (c.contexts[0] as (typeof ORDER)[number]);
/**
 * The sheet's own order (design-spec 7.4: ⌘, then ⌘K, ⌘/ and ⌃⌘S): these lead their group in this order, the rest
 * follow in registry order. COMMANDS itself keeps app.palette last (R-10).
 */
const SHEET_ORDER: readonly CommandId[] = ['app.settings', 'app.palette', 'app.shortcuts', 'view.toggleSidebar'];
const sheetRank = (id: CommandId) => {
  const i = SHEET_ORDER.indexOf(id);
  return i < 0 ? SHEET_ORDER.length : i;
};
/**
 * design-spec 7.4 팔레트·대화상자: ↑ ↓ move the palette's cursor, ↩ runs it (or a sheet's default button), esc closes.
 * Spelled per platform like the registry keys.
 */
const DIALOG_KEYS = [
  { label: t.sheets.dialogKeys.move, accelerators: ['Up', 'Down'], alternatives: true },
  { label: t.sheets.dialogKeys.run, accelerators: ['Enter'] },
  { label: t.sheets.dialogKeys.close, accelerators: ['Escape'] },
] as const;

/**
 * design-spec 7.4 앱: ⌃⌘F 전체 화면(시스템). Main builds the item outside the registry (a plain item on macOS, Electron's
 * togglefullscreen role on F11 elsewhere: main/menu/app-menu.ts), so it is a static row here, marked `system`, after the
 * registry's app rows. The registry stays the only source of commands and their keys.
 */
const SYSTEM_APP_ROWS = (platform: string): ShortcutRow[] => {
  const accelerator = platform === 'darwin' ? 'Ctrl+Cmd+F' : 'F11';
  return [{ label: t.sheets.fullScreen, keys: acceleratorKeys(accelerator, platform), spoken: acceleratorLabel(accelerator, platform), system: true }];
};

/** The colour keys as one line (spec 4.2): the first and last slot's key, spelled the way the platform spells a key. */
function colorKeysRow(platform: string): ShortcutRow {
  const slots = COMMANDS.filter((c) => tagSlot(c.id) !== null && c.key !== undefined);
  const first = keySpecKeys(slots[0]!.key!, platform).at(-1)!;
  const last = keySpecKeys(slots.at(-1)!.key!, platform).at(-1)!;
  return { label: t.sheets.colorKeys.label, keys: [`${first}–${last}`], spoken: t.sheets.colorKeys.spoken(first, last) };
}

/**
 * The lines of design-spec 7.4 that name two keys ("⌘G / ⇧⌘G"): one row for the pair, at the place of its `anchor` in the registry
 * order, standing for the commands it `takes`. `view`: the label by the view the sheet was opened from.
 */
interface PairSpec {
  anchor: CommandId;
  takes: readonly [CommandId, ...CommandId[]];
  label: (view?: 'library' | 'viewer') => string;
  /** The commands whose keys are the two chords. */
  a: CommandId;
  b: CommandId;
  /** A third chord on the same line (⌥⌘2 / ⌥⌘3 / ⌥⌘4, R-X19): its keys come after the second's, as the reader's zoom line does. */
  c?: CommandId;
}
const spec = (id: CommandId) => COMMANDS.find((c) => c.id === id)!;
const accelOf = (id: CommandId): string => spec(id).accelerator!;
/** A command's key as keycaps and as read aloud: its accelerator, or its single key (F6). */
function chordOf(id: CommandId, platform: string): { keys: string[]; spoken: string } {
  const c = spec(id);
  const keys = c.accelerator ? acceleratorKeys(c.accelerator, platform) : keySpecKeys(c.key!, platform);
  return { keys, spoken: c.accelerator ? acceleratorLabel(c.accelerator, platform) : keys.join(platform === 'darwin' ? '' : '+') };
}
const pair = (anchor: CommandId, other: CommandId, label: PairSpec['label']): PairSpec => ({ anchor, takes: [anchor, other], label, a: anchor, b: other });
const triple = (anchor: CommandId, other: CommandId, third: CommandId, label: PairSpec['label']): PairSpec => ({ anchor, takes: [anchor, other, third], label, a: anchor, b: other, c: third });
const TAB_NUMBER_IDS = COMMANDS.filter((c) => c.menu?.hidden).map((c) => c.id);
const PAIRS: readonly PairSpec[] = [
  pair('file.importManaged', 'file.importLinked', () => t.sheets.pairs.import),
  pair('view.nextPane', 'view.previousPane', () => t.sheets.pairs.panes),
  pair('view.textBigger', 'view.textSmaller', (view) => (view === 'viewer' ? t.sheets.pairs.zoom : t.sheets.pairs.text)),
  pair('tab.close', 'tab.reopenClosed', () => t.sheets.pairs.tabClose),
  pair('tab.next', 'tab.previous', () => t.sheets.pairs.tabStep),
  pair('reader.findNext', 'reader.findPrevious', () => t.sheets.pairs.find),
  pair('reader.rotateCw', 'reader.rotateCcw', () => t.sheets.pairs.rotate),
  triple('reader.showThumbnails', 'reader.showOutline', 'reader.showNotes', () => t.sheets.pairs.nav),
  pair('video.back10', 'video.forward10', () => t.sheets.pairs.skip10),
  pair('video.back5', 'video.forward5', () => t.sheets.pairs.skip5),
  pair('video.frameBack', 'video.frameForward', () => t.sheets.pairs.frame),
  pair('video.toggleFullScreen', 'video.exitFullScreen', () => t.sheets.pairs.stage),
  pair('video.slower', 'video.faster', () => t.sheets.pairs.speed),
  pair('nav.historyBack', 'nav.historyForward', () => t.sheets.pairs.history),
  pair('edit.undo', 'edit.redo', () => t.sheets.pairs.undoRedo),
  // ⌃⌘1 / ⌃⌘2 is one line of the design-spec 7.4 table: the two modes of the reader's right panel.
  pair('view.inspectorInfo', 'view.inspectorTutor', () => t.sheets.pairs.inspectorModes),
  // ⌘1 is the library tab, ⌘2…⌘8 the numbered ones, ⌘9 the last: "⌘1…⌘8 / ⌘9" (the chords below are spelled by tabNumbersRow).
  { anchor: 'tab.goTo2', takes: ['nav.back', ...TAB_NUMBER_IDS] as unknown as PairSpec['takes'], label: () => t.sheets.pairs.tabNumbers, a: 'nav.back', b: 'tab.last' },
];
/** A time reader's sheet: 대본 ⌥⌘3, 시간 메모 ⌥⌘4 and 세션 ⌥⌘5 share a line, drawn as the range 3–5, where a PDF's has the thumbnails and the outline on one and the sessions on its own. */
const TIME_NAV = triple('reader.showOutline', 'reader.showNotes', 'reader.showSessions', () => t.sheets.pairs.timeNav);
const PAIR_BY_ANCHOR = new Map(PAIRS.map((p) => [p.anchor, p]));
/**
 * A time reader's skips are one line, "J / L / ← / →" (design-spec 7.4: "10초 뒤/앞, 5초 뒤/앞", R-X19): the row ⇧⌘M adds to the sheet is paid for here.
 * The line stands for the four commands, so none is a row of its own on a time reader's sheet.
 */
const SKIPS: readonly CommandId[] = ['video.back10', 'video.forward10', 'video.back5', 'video.forward5'];
function skipRow(platform: string): ShortcutRow {
  const [a, b, c, d] = SKIPS.map((id) => chordOf(id, platform));
  return { label: t.sheets.pairs.skip, keys: a!.keys, pairKeys: b!.keys, moreKeys: [c!.keys, d!.keys], spoken: [a, b, c, d].map((x) => x!.spoken).join(' / ') };
}
/** Every command a pair row stands for (its anchor included): none of them is also a row of its own. */
const PAIR_TAKEN = new Set<CommandId>(PAIRS.flatMap((p) => p.takes));

/** The keycaps of a pair's two chords; "⌘1…⌘8 / ⌘9" spells the first as a range. */
function pairRow(p: PairSpec, platform: string, view?: 'library' | 'viewer'): ShortcutRow {
  const range = p.anchor === 'tab.goTo2';
  const first = chordOf(p.a, platform);
  const second = chordOf(p.b, platform);
  const last = acceleratorKeys(accelOf('tab.goTo8'), platform).at(-1)!;
  const keys = range ? [...first.keys.slice(0, -1), `${first.keys.at(-1)!}–${last}`] : first.keys;
  const spokenA = range ? `${first.spoken}${t.sheets.tabNumbersTo}${acceleratorLabel(accelOf('tab.goTo8'), platform)}` : first.spoken;
  const third = p.c === undefined ? null : chordOf(p.c, platform);
  const spoken = `${spokenA} / ${second.spoken}${third ? ` / ${third.spoken}` : ''}`;
  // Three chords of one modifier set (⌥⌘2 / ⌥⌘3 / ⌥⌘4) are drawn as one range, "⌥⌘ 2–4", as ⌘1–8 is: three caps sets would not fit a column on Linux ("Ctrl Alt 2 / Ctrl Alt 3 / …"). Spoken still names each.
  if (third) return { label: p.label(view), keys: [...first.keys.slice(0, -1), `${first.keys.at(-1)!}–${third.keys.at(-1)!}`], spoken };
  return { label: p.label(view), keys, pairKeys: second.keys, spoken };
}

/**
 * The annotation tools are one line of 리더, on a PDF's sheet alone (R-X19): "H U N P E, esc", design-spec 7.4's own line. Six rows would add 174 px
 * to a sheet that has two to spare, and a group of their own 58; the line stands for the six commands, so none is a row of its own, and ⌘+ / ⌘− / ⌘0
 * are one line in the reader (below) to pay for it. The keys are read from the registry.
 */
const TOOL_KEYS: readonly CommandId[] = ['annotate.highlight', 'annotate.underline', 'annotate.note', 'annotate.pen', 'annotate.eraser'];
const TOOL_ESC: CommandId = 'annotate.select';
const TOOL_IDS: ReadonlySet<CommandId> = new Set<CommandId>([...TOOL_KEYS, TOOL_ESC]);
function toolsRow(platform: string): ShortcutRow {
  const keys = TOOL_KEYS.flatMap((id) => keySpecKeys(spec(id).key!, platform));
  const esc = keySpecKeys(spec(TOOL_ESC).key!, platform);
  return { label: t.sheets.pairs.tools, keys, pairKeys: esc, spoken: `${keys.join(' ')}, ${esc.join(' ')}` };
}
/** The reader's zoom: ⌘+ / ⌘− / ⌘0 on one line (design-spec 7.4), where the library's sheet keeps its two. */
function zoomRow(platform: string): ShortcutRow {
  const [bigger, smaller, reset] = (['view.textBigger', 'view.textSmaller', 'view.textReset'] as const).map((id) => chordOf(id, platform));
  return { label: t.sheets.pairs.zoomAll, keys: bigger!.keys, pairKeys: smaller!.keys, moreKeys: [reset!.keys], spoken: `${bigger!.spoken} / ${smaller!.spoken} / ${reset!.spoken}` };
}

/** What a video reader reports while a video plays or waits: the commands the reader's list keeps for it are the ones this says yes to. */
const VIDEO_READER: CommandContextState = { view: 'viewer', blocked: false, textSize: 13, libraryCount: 0, selectionCount: 0, selectionAvailable: 0, selectionRelinkable: 0, ...NO_LIBRARY_VIEW, videoOpen: true, videoCaptions: true, tutorConsented: true, attachTarget: 'frame' };
/** A row of the reader group that a video reader cannot use (the PDF's and the picture's own keys): left out of its sheet. */
const unusableInVideo = (c: (typeof COMMANDS)[number]): boolean => !isCommandAvailable(c.id, VIDEO_READER);
/** A key of the time readers' tutor alone (붙이기: a video's frame, an audio's sentence now): the sheets of the PDF and the library leave it out, as they leave out the video's keys. The audio sheet is told by the rules above. */
const VIDEO_TUTOR_KEYS: ReadonlySet<CommandId> = new Set<CommandId>(['tutor.attach']);
/** A key of a PDF's tutor alone (영역 붙이기): only the PDF sheet lists it — the library's and the time readers' sheets have no use for it and would lengthen (R-D34b). */
const PDF_TUTOR_KEYS: ReadonlySet<CommandId> = new Set<CommandId>(['tutor.attachRegion']);
/**
 * An audio reader keeps what a video reader has except the frame steps and the full screen. Those are told apart by the same rules the
 * keys run on, with a video that has a track and is on its stage (esc is a command only there), so no list of ids is kept here.
 */
const VIDEO_READER_ALL: CommandContextState = { ...VIDEO_READER, videoCaptionsOn: true, videoStage: true };
// An audio reports no frame to attach but its sentence now (spec 3.6), so 붙이기 is on in both.
const AUDIO_READER_ALL: CommandContextState = { ...VIDEO_READER_ALL, audioOpen: true, attachTarget: 'cueNow' };
/** The same pair off the stage, where the stage's own rule (esc) is off and a key that needs the panel (the frame) is on. */
const VIDEO_READER_PANEL: CommandContextState = { ...VIDEO_READER, videoCaptionsOn: true };
const AUDIO_READER_PANEL: CommandContextState = { ...VIDEO_READER_PANEL, audioOpen: true, attachTarget: 'cueNow' };
const unusableInAudio = (c: (typeof COMMANDS)[number]): boolean =>
  (isCommandAvailable(c.id, VIDEO_READER_ALL) && !isCommandAvailable(c.id, AUDIO_READER_ALL)) || (isCommandAvailable(c.id, VIDEO_READER_PANEL) && !isCommandAvailable(c.id, AUDIO_READER_PANEL));

/**
 * The ⌘/ sheet: every registry shortcut by its first context (labelled as the menus label it), the system's 전체 화면
 * after the app rows, then the palette and dialog keys. `view`: ⌘F ⌘+ ⌘− ⌘0 are named as that view's menu names them, and from
 * the reader they are listed under 리더 (moved from 라이브러리, not repeated).
 */
export function shortcutGroups(platform: string, shown?: 'library' | 'viewer' | 'video' | 'audio'): ShortcutGroup[] {
  // A video's or an audio's reader is a viewer whose list also holds the video's keys.
  const timed = shown === 'video' || shown === 'audio';
  const view = timed ? 'viewer' : shown;
  const groups = ORDER.map((ctx) => ({
    title: ctx === 'video' && shown === 'audio' ? t.sheets.groups.audio : t.sheets.groups[ctx],
    // The video's keys are listed from a video's reader only: a PDF's or the library's sheet has no use for them, and they would lengthen it.
    // Opened from a reader, the list holds that reader's keys: a video's shows 동영상 and not the PDF's and the picture's; theirs not 동영상.
    rows: COMMANDS.filter((c) => groupOf(c, view) === ctx && (ctx !== 'video' || timed) && (timed || !VIDEO_TUTOR_KEYS.has(c.id)) && (shown === 'viewer' || !PDF_TUTOR_KEYS.has(c.id)) && !(ctx === 'viewer' && timed && unusableInVideo(c)) && !(shown === 'audio' && (ctx === 'viewer' || ctx === 'video') && unusableInAudio(c)))
      .sort((a, b) => sheetRank(a.id) - sheetRank(b.id)) // stable: the rest keep the registry order
      .flatMap((c): ShortcutRow[] => {
        if (timed && c.id === SKIPS[0]) return [skipRow(platform)];
        if (timed && SKIPS.includes(c.id)) return [];
        if (timed && c.id === TIME_NAV.anchor) return [pairRow(TIME_NAV, platform, view)];
        if (timed && TIME_NAV.takes.includes(c.id)) return [];
        if (TOOL_IDS.has(c.id)) return [];
        if (shown === 'viewer' && c.id === 'view.textBigger') return [zoomRow(platform)];
        if (shown === 'viewer' && (c.id === 'view.textSmaller' || c.id === 'view.textReset')) return [];
        const stands = PAIR_BY_ANCHOR.get(c.id);
        if (stands) return [pairRow(stands, platform, view)];
        if (PAIR_TAKEN.has(c.id) || (c.accelerator === undefined && c.key === undefined) || tagSlot(c.id) !== null || c.menu?.hidden) return [];
        // Two keys that each do it (K and Space) are one row, "K · 스페이스", drawn apart like the palette's ↑ ↓.
        if (c.alsoKey) {
          const both = [...keySpecKeys(c.key!, platform), ...keySpecKeys(c.alsoKey, platform)];
          return [{ label: commandLabel(c, platform), keys: both, spoken: both.join(' · '), alternatives: true }];
        }
        const keys = c.accelerator ? acceleratorKeys(c.accelerator, platform) : keySpecKeys(c.key!, platform);
        // A single key is spoken like an accelerator: ⇧F6 on macOS, Shift+F6 elsewhere.
        const spoken = c.accelerator ? acceleratorLabel(c.accelerator, platform) : keys.join(platform === 'darwin' ? '' : '+');
        return [{ label: commandLabel(c, platform, view ? { view } : {}), keys, spoken }];
      }),
  }))
    .map((g, i) => (ORDER[i] === 'app' ? { ...g, rows: [...g.rows, ...SYSTEM_APP_ROWS(platform)] } : g))
    // The eight colour keys are one line, last in 정리 (spec 4.2).
    .map((g, i) => (ORDER[i] === 'organize' ? { ...g, rows: [...g.rows, colorKeysRow(platform)] } : g))
    // The tools line closes the PDF's 리더 group (R-X19).
    .map((g, i) => (ORDER[i] === 'viewer' && shown === 'viewer' ? { ...g, rows: [...g.rows, toolsRow(platform)] } : g))
    .filter((g) => g.rows.length > 0);
  // A time reader's sheet has no 리더 group (design-spec 7.4): the panel modes and the sidebar's lists stand in 앱 after ⌃⌘S, where 7.4 has
  // them, and ⌘F ends its own group after the playback keys (R-D13: video 772, audio 743 within the 774 room).
  const reader = groups.findIndex((g) => g.title === t.sheets.groups.viewer);
  const playback = groups.findIndex((g) => g.title === t.sheets.groups.video || g.title === t.sheets.groups.audio);
  const app = groups.findIndex((g) => g.title === t.sheets.groups.app);
  if (timed && reader >= 0 && playback >= 0 && app >= 0) {
    const panelLines = new Set<string>([t.sheets.pairs.inspectorModes, t.sheets.pairs.timeNav]);
    const moved = groups[reader]!.rows.filter((r) => panelLines.has(r.label));
    // ⌘Z / ⇧⌘Z stands with the playback keys on a time reader's sheet (R-X19): in 앱 the video's would be 801, over the 774 room.
    const undoRow = groups[app]!.rows.filter((r) => r.label === t.sheets.pairs.undoRedo);
    // ⇧⌘M follows ⇧⌘A (R-X19).
    const memoLabel = commandById('video.addMemo').label;
    const memoRow = groups[playback]!.rows.filter((r) => r.label === memoLabel);
    groups[playback] = { ...groups[playback]!, rows: [...groups[playback]!.rows.filter((r) => r.label !== memoLabel), ...groups[reader]!.rows.filter((r) => !panelLines.has(r.label)), ...memoRow, ...undoRow] };
    groups[app] = { ...groups[app]!, rows: [...groups[app]!.rows.filter((r) => r.label !== t.sheets.pairs.undoRedo).slice(0, SHEET_ORDER.length), ...moved, ...groups[app]!.rows.filter((r) => r.label !== t.sheets.pairs.undoRedo).slice(SHEET_ORDER.length)] };
    groups.splice(reader, 1);
  }
  // A PDF's sheet gains 영역 붙이기 and keeps within the 774 room (R-D34b): the panel modes line (정보 / 튜터) stands in 앱 after ⌃⌘S, as the time readers' does.
  if (shown === 'viewer' && reader >= 0 && app >= 0) {
    const moved = groups[reader]!.rows.filter((r) => r.label === t.sheets.pairs.inspectorModes);
    groups[reader] = { ...groups[reader]!, rows: groups[reader]!.rows.filter((r) => r.label !== t.sheets.pairs.inspectorModes) };
    groups[app] = { ...groups[app]!, rows: [...groups[app]!.rows.slice(0, SHEET_ORDER.length), ...moved, ...groups[app]!.rows.slice(SHEET_ORDER.length)] };
  }
  const dialogs: ShortcutGroup = {
    title: t.sheets.groups.dialogs,
    rows: DIALOG_KEYS.map((r) => ({
      label: r.label,
      keys: r.accelerators.flatMap((a) => acceleratorKeys(a, platform)),
      spoken: r.accelerators.map((a) => acceleratorLabel(a, platform)).join(' '),
      ...('alternatives' in r ? { alternatives: true as const } : {}),
    })),
  };
  return [...groups, dialogs];
}

/** A group's height as sheet.css draws it: its label (16 + 8), the card (4 + 4) and 28 px rows with 1 px between. */
const groupHeight = (g: ShortcutGroup): number => 31 + 29 * g.rows.length;
const GROUP_GAP = 16;
const columnHeight = (groups: readonly ShortcutGroup[]): number => groups.reduce((h, g, i) => h + groupHeight(g) + (i > 0 ? GROUP_GAP : 0), 0);

/**
 * The wide sheet's two columns (design-spec 6 시트, 넓게): the groups in ORDER, read down the first column and then
 * the second, never split; cut where the taller column is shortest, so the sheet stays short as commands are added.
 */
export function shortcutColumns(groups: readonly ShortcutGroup[]): [ShortcutGroup[], ShortcutGroup[]] {
  if (groups.length < 2) return [[...groups], []];
  let cut = 1;
  let best = Infinity;
  for (let k = 1; k < groups.length; k++) {
    const taller = Math.max(columnHeight(groups.slice(0, k)), columnHeight(groups.slice(k)));
    if (taller < best) {
      best = taller;
      cut = k;
    }
  }
  return [groups.slice(0, cut), groups.slice(cut)];
}
