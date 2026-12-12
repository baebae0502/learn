import type { BaseWindow, MenuItemConstructorOptions, PopupOptions } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { COMMANDS, NO_LIBRARY_VIEW, type CommandContextState, type CommandTargetInfo } from '@learn/domain';
import { ALL_COMMANDS, ALL_SUBMENUS, LIBRARY } from './testing';

const popups: Array<{ template: MenuItemConstructorOptions[]; options: PopupOptions }> = [];

vi.mock('electron', () => ({
  Menu: {
    buildFromTemplate: (template: MenuItemConstructorOptions[]) => ({
      popup: (options: PopupOptions) => popups.push({ template, options }),
    }),
  },
  nativeImage: { createFromBuffer: (_png: Buffer, opts: { scaleFactor: number }) => ({ scale: opts.scaleFactor }) },
}));

const { contextMenuEntries, kindHasMenu, popupCommandMenu } = await import('./context-menu');

const LIB: CommandContextState = { view: 'library', blocked: false, textSize: 13, libraryCount: 0, selectionCount: 0, selectionAvailable: 0, selectionRelinkable: 0, ...NO_LIBRARY_VIEW };
const target = (storageMode: 'managed' | 'linked', availability: 'available' | 'missing'): CommandTargetInfo => ({ kind: 'item', storageMode, availability });
const ids = (entries: ReturnType<typeof contextMenuEntries>) => entries.map((e) => (e === 'separator' ? '-' : e.id));
const win = {} as BaseWindow;
/** Electron calls click(menuItem, window, event); the menuItem carries the template's `enabled`. */
const click = (t: MenuItemConstructorOptions) => t.click!({ enabled: t.enabled ?? true } as never, undefined, {} as never);

beforeEach(() => {
  popups.length = 0;
});

describe('context menu entries (registry + isCommandAvailable)', () => {
  it('an available file: 열기, then Finder에서 보기 and 사본 내보내기…; a missing linked file: 다시 연결… first (기본 앱으로 열기 never)', () => {
    expect(ids(contextMenuEntries('item', COMMANDS, LIB, [target('managed', 'available')], 'darwin'))).toEqual(['item.open', 'item.openInBackground', '-', 'item.showInFolder', 'item.exportCopy', 'item.exportNotes', '-', 'item.trash']);
    const missing = contextMenuEntries('item', COMMANDS, LIB, [target('linked', 'missing')], 'darwin');
    expect(ids(missing)).toEqual(['item.relink', '-', 'item.open', 'item.openInBackground', '-', 'item.showInFolder', 'item.exportCopy', 'item.exportNotes', '-', 'item.trash']);
    // No file to reveal or copy; the item can still go to the trash.
    expect(missing.slice(-5)).toEqual([
      { id: 'item.showInFolder', label: 'Finder에서 보기', enabled: false },
      { id: 'item.exportCopy', label: '사본 내보내기…', enabled: false }, { id: 'item.exportNotes', label: '필기\u00a0내보내기…', enabled: true }, // its notes are in the database
      'separator',
      { id: 'item.trash', label: '휴지통으로 이동', enabled: true },
    ]);
  });
  it('disables (not hides) the other commands that cannot run, and everything while blocked', () => {
    const disabled = [{ id: 'item.open', label: '열기', enabled: false }, { id: 'item.openInBackground', label: '새\u00a0탭에서 열기', enabled: false }, 'separator', { id: 'item.showInFolder', label: 'Finder에서 보기', enabled: false }, { id: 'item.exportCopy', label: '사본 내보내기…', enabled: false }, { id: 'item.exportNotes', label: '필기\u00a0내보내기…', enabled: false }];
    const two = contextMenuEntries('item', COMMANDS, LIB, [target('managed', 'available'), target('managed', 'available')], 'darwin');
    // Several items open as several tabs (named with the number); Finder and the copy take one.
    expect(two).toEqual([
      { id: 'item.open', label: '탭 2개로 열기', enabled: true }, { id: 'item.openInBackground', label: '새\u00a0탭 2개로 열기', enabled: true }, 'separator',
      { id: 'item.showInFolder', label: 'Finder에서 보기', enabled: false }, { id: 'item.exportCopy', label: '사본 내보내기…', enabled: false }, { id: 'item.exportNotes', label: '필기\u00a0내보내기…', enabled: false }, 'separator', { id: 'item.trash', label: '휴지통으로 이동', enabled: true },
    ]);
    expect(contextMenuEntries('item', COMMANDS, { ...LIB, blocked: true }, [target('linked', 'missing')], 'darwin')).toEqual([...disabled, 'separator', { id: 'item.trash', label: '휴지통으로 이동', enabled: false }]);
  });
  it('names the file manager off macOS (labelOff)', () => {
    expect(contextMenuEntries('item', COMMANDS, LIB, [target('managed', 'available')], 'linux').at(-5)).toEqual({ id: 'item.showInFolder', label: '폴더에서 보기', enabled: true });
  });
  it('a kind without commands yet (column) gives no entries and says so; the tag kind has the chip menu, greyed with no tag', () => {
    expect(contextMenuEntries('column', COMMANDS, LIB, [], 'darwin')).toEqual([]);
    expect(kindHasMenu('column', COMMANDS)).toBe(false);
    expect(kindHasMenu('tag', COMMANDS)).toBe(true);
    expect(contextMenuEntries('tag', COMMANDS, LIB, [], 'darwin').every((e) => e === 'separator' || e.enabled === false)).toBe(true);
    expect(kindHasMenu('item', COMMANDS)).toBe(true);
    expect(kindHasMenu('collection', COMMANDS)).toBe(true);
    expect(kindHasMenu('collection', ALL_COMMANDS, ALL_SUBMENUS)).toBe(true); // a kind a command or a group lists is a menu
    expect(kindHasMenu('tag', ALL_COMMANDS, ALL_SUBMENUS)).toBe(true);
  });
});

describe('popupCommandMenu', () => {
  // Hand-written entries: the popup mechanics do not depend on what the registry holds.
  const entries = [
    { id: 'item.open', label: '열기', enabled: true },
    'separator',
    { id: 'item.relink', label: '다시 연결…', enabled: false },
  ] as const;

  it('pops up at the given point in the given window, with ids, labels, enabled flags and separators', () => {
    void popupCommandMenu(entries, { window: win, x: 10.6, y: 20.2 });
    expect(popups).toHaveLength(1);
    const { template, options } = popups[0]!;
    expect(options).toMatchObject({ window: win, x: 11, y: 20 });
    expect(template.map((t) => (t.type === 'separator' ? 'separator' : { id: t.id, label: t.label, enabled: t.enabled }))).toEqual([
      { id: 'item.open', label: '열기', enabled: true },
      'separator',
      { id: 'item.relink', label: '다시 연결…', enabled: false },
    ]);
  });

  it('resolves the clicked command id (click before or after the close callback)', async () => {
    const a = popupCommandMenu(entries, { window: win, x: 0, y: 0 });
    click(popups[0]!.template[0]!);
    popups[0]!.options.callback!();
    await expect(a).resolves.toEqual({ commandId: 'item.open' });

    const b = popupCommandMenu(entries, { window: win, x: 0, y: 0 });
    popups[1]!.options.callback!();
    click(popups[1]!.template[0]!);
    await expect(b).resolves.toEqual({ commandId: 'item.open' });
  });

  it('resolves via an item click alone (a stubbed popup never calls the callback)', async () => {
    const p = popupCommandMenu(entries, { window: win, x: 0, y: 0 });
    click(popups[0]!.template[0]!);
    await expect(p).resolves.toEqual({ commandId: 'item.open' });
  });

  it('resolves null when the menu closes without a pick, or a disabled item is clicked', async () => {
    const dismissed = popupCommandMenu(entries, { window: win, x: 0, y: 0 });
    popups[0]!.options.callback!();
    await expect(dismissed).resolves.toBeNull();

    const disabled = popupCommandMenu(entries, { window: win, x: 0, y: 0 });
    click(popups[1]!.template[2]!); // index 1 is the separator
    await expect(disabled).resolves.toBeNull();
  });
});

describe('submenus, marks and values in a context menu (spec 9.1, 9.2)', () => {
  const ONE: CommandContextState = { ...LIB, libraryCount: 9, selectionCount: 1, selectionAvailable: 1 };
  const available = [target('managed', 'available')];
  const item = (itemIds: readonly string[], over: Partial<CommandContextState> = {}, targets: CommandTargetInfo[] = available, organize: typeof LIBRARY | null = LIBRARY) =>
    contextMenuEntries('item', ALL_COMMANDS, { ...ONE, ...over }, targets, 'darwin', { organize, itemIds, submenus: ALL_SUBMENUS });
  /** A menu as readable lines: "라벨 [단축키] ✓(체크) ✗(꺼짐)", a submenu as { 라벨: [...] }. */
  type Line = string | { [label: string]: Line[] };
  const lines = (entries: ReturnType<typeof item>): Line[] =>
    entries.map((e): Line => {
      if (e === 'separator') return '-';
      if ('submenu' in e) return { [`${e.label}${e.enabled ? '' : ' ✗'}`]: lines(e.submenu) };
      return `${e.label}${e.hint ? ` [${e.hint}]` : ''}${e.checked ? ' ✓' : ''}${e.enabled ? '' : ' ✗'}`;
    });
  const NEW = '새\u00a0컬렉션';

  it('the item menu: 열기, the file commands, then 컬렉션에 추가 ▸ and 색 태그 ▸ in the group after them (spec 9.2)', () => {
    expect(lines(item(['i1']))).toEqual([
      '열기', '새\u00a0탭에서 열기', '-', 'Finder에서 보기', '사본 내보내기…', '필기\u00a0내보내기…', '-',
      { '컬렉션에 추가': [NEW, '-', { 분자생물학: ['분자생물학 ✓ ✗', '-', '2장', '10장', '유전학'] }, '시험 ✓ ✗'] },
      { '색 태그': ['시험 범위 [1] ✓', '중요 [3] ✓'] },
      '-', '휴지통으로 이동',
    ]);
  });
  it('the marks follow the whole selection: a collection or tag some of the items lack is not marked, one that all have is', () => {
    expect(lines(item(['i1', 'i2'], { selectionCount: 2, selectionAvailable: 2 }, [...available, ...available])).slice(-4, -2)).toEqual([
      { '컬렉션에 추가': [NEW, '-', { 분자생물학: ['분자생물학 ✓ ✗', '-', '2장', '10장', '유전학'] }, '시험'] },
      { '색 태그': ['시험 범위 [1]', '중요 [3] ✓'] },
    ]);
  });
  it('a submenu is greyed with its command (a blocked window), and a group with no colour tag is left out with its separator', () => {
    const blocked = lines(item(['i1'], { blocked: true }));
    expect(blocked.at(-1)).toEqual('휴지통으로 이동 ✗');
    expect(blocked.at(-4)).toEqual({ '컬렉션에 추가 ✗': [`${NEW} ✗`, '-', { '분자생물학 ✗': ['분자생물학 ✓ ✗', '-', '2장 ✗', '10장 ✗', '유전학 ✗'] }, '시험 ✓ ✗'] });
    expect(blocked.at(-3)).toEqual({ '색 태그 ✗': ['시험 범위 [1] ✓ ✗', '중요 [3] ✓ ✗'] });
    expect(lines(item(['i1'], {}, available, { ...LIBRARY, tags: [] }))).toEqual([
      '열기', '새\u00a0탭에서 열기', '-', 'Finder에서 보기', '사본 내보내기…', '필기\u00a0내보내기…', '-',
      { '컬렉션에 추가': [NEW, '-', { 분자생물학: ['분자생물학 ✓ ✗', '-', '2장', '10장', '유전학'] }, '시험 ✓ ✗'] },
      '-', '휴지통으로 이동',
    ]);
  });
  it('a library that was not read gives no 컬렉션에 추가 ▸ and no 색 태그 ▸, and no stray separator', () => {
    expect(lines(item(['i1'], {}, available, null))).toEqual(['열기', '새\u00a0탭에서 열기', '-', 'Finder에서 보기', '사본 내보내기…', '필기\u00a0내보내기…', '-', '휴지통으로 이동']);
  });
  it('a tag menu: 색 지정 ▸ for the one tag, the colours as radios with a dot', () => {
    const entries = contextMenuEntries('tag', ALL_COMMANDS, LIB, [{ kind: 'tag', id: 't-key', hasColor: true }], 'darwin', { organize: LIBRARY, tagId: 't-key' });
    const head = (entries as unknown as Array<{ label: string; enabled: boolean; submenu: Array<{ label: string; type: string; checked: boolean; dot: string }> }>).find((e) => e.label === '색 지정')!;
    expect(head).toMatchObject({ label: '색 지정', enabled: true });
    expect(head.submenu.map((r) => [r.label, r.checked])).toEqual([
      ['1 노랑 — 시험 범위', false], ['2 빨강', false], ['3 초록', true], ['4 파랑', false], ['5 보라', false], ['6 자홍', false], ['7 주황', false], ['8 회색', false],
    ]);
    expect(head.submenu.every((r) => r.type === 'radio' && /^#[0-9a-f]{6}$/.test(r.dot))).toBe(true);
    // No tag target: the tag context is off, and the head is greyed with it.
    expect(contextMenuEntries('tag', ALL_COMMANDS, LIB, [], 'darwin', { organize: LIBRARY, tagId: 't-key' })[0]).toMatchObject({ enabled: false });
  });
});

describe('popup: marks, values, submenus and colour dots reach the native template', () => {
  it('builds radios, checkboxes, a display-only shortcut, nested submenus and an icon; the pick carries the row\'s value', async () => {
    const picked = popupCommandMenu(
      [
        { id: 'library.sortBy', label: '연도', enabled: true, args: { column: 'year' }, type: 'radio', checked: true },
        { label: '분자생물학', enabled: true, submenu: [{ id: 'collection.addItems' as never, label: '분자생물학', enabled: true, args: { collectionId: 'c-mb' } }] },
        { id: 'tag.color1' as never, label: '중요', enabled: true, hint: '1', type: 'checkbox', checked: false },
        { id: 'tag.setColor' as never, label: '3 초록', enabled: true, args: { position: 3 }, dot: '#5fb236' },
      ],
      { window: win, x: 1, y: 2 },
    );
    const { template } = popups[0]!;
    expect(template[0]).toMatchObject({ id: 'library.sortBy?column=year', type: 'radio', checked: true });
    expect(template[2]).toMatchObject({ type: 'checkbox', accelerator: '1', registerAccelerator: false });
    expect(template[3]).toMatchObject({ icon: { scale: 2 } });
    click((template[1]!.submenu as MenuItemConstructorOptions[])[0]!);
    await expect(picked).resolves.toEqual({ commandId: 'collection.addItems', args: { collectionId: 'c-mb' } });
  });
  it('a pick made with the shown digit is a real pick: a popup is modal, the page never saw the key', async () => {
    const picked = popupCommandMenu([{ id: 'tag.color1' as never, label: '중요', enabled: true, hint: '1', type: 'checkbox', checked: false }], { window: win, x: 1, y: 2 });
    popups[0]!.template[0]!.click!({ enabled: true } as never, undefined, { triggeredByAccelerator: true } as never);
    await expect(picked).resolves.toEqual({ commandId: 'tag.color1' });
  });
});

describe('the tag menu from the real registry (spec 9.2)', () => {
  const LIB_CTX: CommandContextState = { view: 'library', blocked: false, textSize: 13, libraryCount: 9, selectionCount: 0, selectionAvailable: 0, selectionRelinkable: 0, ...NO_LIBRARY_VIEW };
  /** The labels top to bottom, a submenu as { label: rows }, a separator as "-". */
  type Line = string | { [label: string]: Line[] };
  const lines = (entries: ReturnType<typeof contextMenuEntries>): Line[] =>
    entries.map((e): Line => (e === 'separator' ? '-' : 'submenu' in e ? { [e.label]: lines(e.submenu) } : e.label));
  const menu = (tagId: string, hasColor: boolean) =>
    contextMenuEntries('tag', COMMANDS, LIB_CTX, [{ kind: 'tag', id: tagId, hasColor }], 'darwin', { organize: LIBRARY, tagId });

  it('is 이름 바꾸기 · 색 지정 ▸ · 색 해제, a separator, 태그 삭제…, with the eight colours in the submenu and the slot another tag holds named', () => {
    expect(lines(menu('t-key', true))).toEqual([
      '이름 바꾸기',
      { '색 지정': ['1 노랑 — 시험 범위', '2 빨강', '3 초록', '4 파랑', '5 보라', '6 자홍', '7 주황', '8 회색'] },
      '색 해제',
      '-',
      '태그 삭제…',
    ]);
  });
  it('greys 색 해제 for a tag with no colour, and marks the colour a tag has', () => {
    const plain = menu('t-plain', false);
    expect(plain.find((e) => e !== 'separator' && e.label === '색 해제')).toMatchObject({ enabled: false });
    const coloured = menu('t-key', true);
    const head = coloured.find((e) => e !== 'separator' && 'submenu' in e) as unknown as { submenu: Array<{ label: string; checked?: boolean }> };
    expect(head.submenu.filter((r) => r.checked).map((r) => r.label)).toEqual(['3 초록']);
  });
});

describe('the selection menu and the annotation menu (M9a spec 5.5, R-X24)', () => {
  const VIEWER_CTX: CommandContextState = { ...LIB, view: 'viewer', pdfOpen: true, pdfAnnotatable: true };
  const text = (entries: ReturnType<typeof contextMenuEntries>) => entries.map((e) => (e === 'separator' ? '-' : e.label));

  it('a selection: 하이라이트 ▸ with the eight colours, 밑줄, a separator, 복사 as the page\'s own copy role', () => {
    const entries = contextMenuEntries('pdfSelection', COMMANDS, { ...VIEWER_CTX, pdfSelection: true }, [], 'darwin');
    expect(text(entries)).toEqual(['하이라이트', '밑줄', '노트 추가', '-', '복사하기']);
    const head = entries[0] as unknown as { submenu: Array<{ id: string; label: string; args: unknown; dot: string; checked?: boolean }> };
    expect(head.submenu.map((r) => r.label)).toEqual(['노랑', '빨강', '초록', '파랑', '보라', '자홍', '주황', '회색']);
    expect(head.submenu.map((r) => r.args)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((position) => ({ position })));
    expect(head.submenu.every((r) => r.id === 'annotate.highlightSelection' && /^#[0-9a-f]{6}$/i.test(r.dot) && r.checked === undefined)).toBe(true);
    expect(entries.at(-1)).toEqual({ role: 'copy', label: '복사하기', enabled: true, hint: 'CmdOrCtrl+C' });
  });
  it('is judged on what it asks about, not on a context that has no selection yet: asked with none its two rows are off', () => {
    const [head, underline] = contextMenuEntries('pdfSelection', COMMANDS, VIEWER_CTX, [], 'darwin');
    expect([head, underline]).toMatchObject([{ label: '하이라이트', enabled: false }, { label: '밑줄', enabled: false }]);
  });
  it('an annotation: 색 ▸ with its own colour on, a separator, 필기 삭제 naming ⌫', () => {
    const entries = contextMenuEntries('annotation', COMMANDS, { ...VIEWER_CTX, annotationSelected: true }, [], 'darwin', { color: 4, type: 'highlight' });
    expect(text(entries)).toEqual(['색', '노트 편집', '-', '필기 삭제']);
    const head = entries[0] as unknown as { submenu: Array<{ label: string; checked?: boolean; type?: string }> };
    expect(head.submenu.filter((r) => r.checked).map((r) => r.label)).toEqual(['파랑']);
    expect(head.submenu.every((r) => r.type === 'radio')).toBe(true);
    expect(entries.at(-1)).toMatchObject({ id: 'annotation.delete', enabled: true, hint: 'Backspace' });
  });
  it('a pen stroke has no note to edit; a memo or a card names the row 메모 편집', () => {
    const rows = (type: 'ink' | 'memo' | 'frame' | 'note' | 'underline') => text(contextMenuEntries('annotation', COMMANDS, { ...VIEWER_CTX, annotationSelected: true }, [], 'darwin', { color: 2, type }));
    expect(rows('ink')).toEqual(['색', '-', '필기 삭제']);
    expect(rows('memo')).toEqual(['색', '메모 편집', '-', '필기 삭제']);
    expect(rows('frame')).toEqual(['색', '메모 편집', '-', '필기 삭제']);
    expect(rows('note')).toEqual(['색', '노트 편집', '-', '필기 삭제']);
    expect(rows('underline')).toEqual(['색', '노트 편집', '-', '필기 삭제']);
  });
  it('a check question (plan P-13: no colour, no editing) has 필기 삭제 alone, naming ⌫', () => {
    const entries = contextMenuEntries('annotation', COMMANDS, { ...VIEWER_CTX, annotationSelected: true }, [], 'darwin', { color: null, type: 'card' });
    expect(text(entries)).toEqual(['필기 삭제']);
    expect(entries[0]).toMatchObject({ id: 'annotation.delete', enabled: true, hint: 'Backspace' });
  });
  it('the popup turns the role row into an Electron role item and the colour rows into dotted radios that answer their value', async () => {
    const entries = contextMenuEntries('pdfSelection', COMMANDS, { ...VIEWER_CTX, pdfSelection: true }, [], 'darwin');
    const picked = popupCommandMenu(entries, { window: win, x: 3, y: 4 });
    const template = popups[0]!.template;
    expect(template.at(-1)).toEqual({ role: 'copy', label: '복사하기', enabled: true, accelerator: 'CmdOrCtrl+C', registerAccelerator: false });
    const colours = (template[0]!.submenu as MenuItemConstructorOptions[]);
    expect(colours[2]).toMatchObject({ id: 'annotate.highlightSelection?position=3', label: '초록' });
    click(colours[2]!);
    expect(await picked).toEqual({ commandId: 'annotate.highlightSelection', args: { position: 3 } });
  });
  it('kindHasMenu knows both kinds', () => {
    expect(kindHasMenu('pdfSelection', COMMANDS)).toBe(true);
    expect(kindHasMenu('annotation', COMMANDS)).toBe(true);
  });
});
