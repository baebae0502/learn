import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnnotationsRepository, LibraryRepository, type Db } from '@learn/db';
import { LearnError, newId, type Result, type SourceAnchor } from '@learn/domain';
import { freshDb, seedItem } from '../../../../../packages/db/test/fixtures';
import { mainStrings } from '../strings';
import type { LibraryContext } from '../library-context';
import { fakeSender, stubDeps } from './test-deps';

type Listener = (event: unknown, raw: unknown) => Promise<Result<unknown>>;
const handlers = new Map<string, Listener>();
const sent: Array<{ win: number; channel: string; payload: unknown }> = [];
const win = (id: number) => ({ isDestroyed: () => false, webContents: { id, isDestroyed: () => false, send: (channel: string, payload: unknown) => sent.push({ win: id, channel, payload }) } });
const panel = { answer: null as string | null, calls: [] as Array<{ parent: unknown; options: { title?: string; defaultPath?: string; filters?: Array<{ extensions: string[] }> } }>, hold: null as (() => void) | null };
const SENDER = 61;
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: Listener) => handlers.set(channel, fn) },
  BrowserWindow: { getAllWindows: () => [win(SENDER), win(62), win(63)], fromWebContents: () => 'MAIN' },
  dialog: {
    showSaveDialog: async (parent: unknown, options: never) => {
      panel.calls.push({ parent, options });
      await new Promise<void>((resolve) => { if (panel.hold) panel.hold = resolve; else resolve(); });
      return panel.answer === null ? { canceled: true, filePath: '' } : { canceled: false, filePath: panel.answer };
    },
  },
  app: { getPath: () => '/dl' },
  shell: {},
}));

const { createHandle } = await import('./register');
const { registerAnnotationsIpc } = await import('./annotations');

let db: Db;
let repo: AnnotationsRepository;
let ctx: LibraryContext;
let item: ReturnType<typeof seedItem>;
let tmp: string;
let libraryRoot: string;
registerAnnotationsIpc(createHandle(null), stubDeps({ getContext: () => ctx }));
const MAIN_PAGE = fakeSender(SENDER, 'main');
const SETTINGS_PAGE = fakeSender(64, 'settings');
const call = (channel: string, raw?: unknown, sender = MAIN_PAGE) => handlers.get(channel)!({ sender, senderFrame: { url: 'learn://app/index.html?window=main' } }, raw);

const region = (rev: string): SourceAnchor => ({ kind: 'pdf', revisionId: rev, precision: 'region', pageIndex: 0, quads: [[0, 0, 10, 0, 0, 10, 10, 10]], coordinateSpace: 'pdf-user-space' });
const noteOp = (id = newId(), text = '세포막') => ({ op: 'create', annotation: { id, type: 'note', color: 1, anchor: region(item.revisionId), body: { text } } });
const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const jpeg = (w = 640, h = 360) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...u16(4), 0x4a, 0x46, 0xff, 0xc0, ...u16(11), 8, ...u16(h), ...u16(w), 1, 1, 0x11, 0, 0xff, 0xda, ...u16(3), 0, 0, 0x7f, 0xff, 0xd9]);
const frameOp = (id: string, image: { width: number; height: number; data: string }) => ({
  op: 'create', annotation: { id, type: 'frame', color: 1, anchor: { kind: 'video', revisionId: item.revisionId, startMs: 5000, endMs: 5000, frame: { atMs: 5000, width: 1920, height: 1080 } }, body: { text: '', strokes: [] }, image },
});

beforeEach(() => {
  db = freshDb();
  repo = new AnnotationsRepository(db);
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-annotations-ipc-'));
  libraryRoot = path.join(tmp, 'library');
  fs.mkdirSync(path.join(libraryRoot, 'assets', 'ab'), { recursive: true });
  fs.mkdirSync(path.join(libraryRoot, 'staging'));
  fs.mkdirSync(path.join(tmp, 'out'));
  ctx = { db, repo: new LibraryRepository(db), annotations: repo, layout: { root: libraryRoot } } as unknown as LibraryContext;
  item = seedItem(db, { title: '세포/신호: 개요' });
  sent.length = 0;
  panel.answer = null;
  panel.calls.length = 0;
  panel.hold = null;
  delete (globalThis as { __learnAnnotationFails?: unknown }).__learnAnnotationFails;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'debug').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('annotations:apply', () => {
  it('saves a batch, answers the versions, and tells the windows other than the sender once, with the ids and the origin', async () => {
    const op = noteOp();
    const r = await call('annotations:apply', { itemId: item.itemId, operationId: newId(), ops: [op] });
    expect(r).toEqual({ ok: true, data: { versions: [{ id: op.annotation.id, version: 1 }] } });
    const listed = await call('annotations:list', { itemId: item.itemId });
    expect(listed).toMatchObject({ ok: true, data: { annotations: [{ id: op.annotation.id }], cards: [] } });
    expect(sent).toEqual([62, 63].map((w) => ({ win: w, channel: 'evt:annotations-changed', payload: { itemId: item.itemId, reason: 'saved', ids: [op.annotation.id], origin: SENDER } })));
  });

  it('counts the saves that committed and those that failed, when the hooks keep the table', async () => {
    const saves = { ok: 0, failed: 0 };
    (globalThis as { __learnAnnotationSaves?: typeof saves }).__learnAnnotationSaves = saves;
    try {
      await call('annotations:apply', { itemId: item.itemId, operationId: newId(), ops: [noteOp()] });
      await call('annotations:apply', { itemId: item.itemId, operationId: newId(), ops: [{ op: 'update', id: newId(), expectedVersion: 1, color: 2 }] });
      expect(saves).toEqual({ ok: 1, failed: 1 });
    } finally {
      delete (globalThis as { __learnAnnotationSaves?: unknown }).__learnAnnotationSaves;
    }
  });

  it('a refused batch writes nothing and announces nothing', async () => {
    const r = await call('annotations:apply', { itemId: item.itemId, operationId: newId(), ops: [{ op: 'update', id: newId(), expectedVersion: 1, color: 2 }] });
    expect(r).toMatchObject({ ok: false, code: 'VERSION_CONFLICT' });
    expect(sent).toEqual([]);
  });

  it('only the main window may call it, and a schema breach is VALIDATION_FAILED', async () => {
    expect(await call('annotations:apply', { itemId: item.itemId, operationId: newId(), ops: [noteOp()] }, SETTINGS_PAGE)).toMatchObject({ ok: false, code: 'PERMISSION_DENIED' });
    expect(await call('annotations:apply', { itemId: item.itemId, operationId: newId(), ops: [] })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(await call('annotations:apply', { itemId: item.itemId, operationId: newId(), ops: [noteOp()], extra: 1 })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
  });

  it('a hook failure throws an error whose code is SQLite\'s, which the wrapper turns into DISK_FULL, PERMISSION_DENIED or INTERNAL — then the saves work again', async () => {
    const mk = async () => call('annotations:apply', { itemId: item.itemId, operationId: newId(), ops: [noteOp()] });
    for (const [hook, expected] of [['DISK_FULL', 'DISK_FULL'], ['PERMISSION_DENIED', 'PERMISSION_DENIED'], ['INTERNAL', 'INTERNAL']] as const) {
      (globalThis as { __learnAnnotationFails?: unknown }).__learnAnnotationFails = { n: 1, code: hook };
      expect(await mk(), hook).toMatchObject({ ok: false, code: expected });
      expect(repo.list(item.itemId).annotations).toEqual([]);
    }
    expect(sent).toEqual([]);
    (globalThis as { __learnAnnotationFails?: unknown }).__learnAnnotationFails = { n: 2, code: 'DISK_FULL' };
    expect(await mk()).toMatchObject({ ok: false });
    expect(await mk()).toMatchObject({ ok: false });
    expect(await mk()).toMatchObject({ ok: true });
  });

  it('a frame is stored with a picture main checked: its sha256 is of the stored bytes', async () => {
    const id = newId();
    const bytes = jpeg();
    const r = await call('annotations:apply', { itemId: seedVideo().itemId, operationId: newId(), ops: [frameOp(id, { width: 640, height: 360, data: bytes.toString('base64') })] });
    expect(r).toMatchObject({ ok: true });
    const row = db.prepare('SELECT sha256, bytes FROM annotation_images WHERE annotation_id = ?').get(id) as { sha256: string; bytes: Buffer };
    expect(row.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(Buffer.from(row.bytes).equals(bytes)).toBe(true);
  });

  it('a frame with a broken JPEG or a size that is not its own is VALIDATION_FAILED, and nothing is written', async () => {
    const video = seedVideo();
    const id = newId();
    const wrongSize = await call('annotations:apply', { itemId: video.itemId, operationId: newId(), ops: [frameOp(id, { width: 641, height: 360, data: jpeg().toString('base64') })] });
    const broken = await call('annotations:apply', { itemId: video.itemId, operationId: newId(), ops: [frameOp(id, { width: 640, height: 360, data: Buffer.from('not a jpeg at all').toString('base64') })] });
    expect(wrongSize).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(broken).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(db.prepare('SELECT COUNT(*) FROM annotations').pluck().get()).toBe(0);
    expect(sent).toEqual([]);
  });

  it('a picture on anything but a frame is refused', async () => {
    const op = noteOp();
    (op.annotation as Record<string, unknown>)['image'] = { width: 640, height: 360, data: jpeg().toString('base64') };
    expect(await call('annotations:apply', { itemId: item.itemId, operationId: newId(), ops: [op] })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
  });

  it('logs the counts and the code, never a note\'s text or a picture\'s base64', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const secret = '비밀스러운 메모 내용';
    expect(await call('annotations:apply', { itemId: item.itemId, operationId: newId(), ops: [noteOp(newId(), secret)] })).toMatchObject({ ok: true });
    (globalThis as { __learnAnnotationFails?: unknown }).__learnAnnotationFails = { n: 1, code: 'DISK_FULL' };
    await call('annotations:apply', { itemId: item.itemId, operationId: newId(), ops: [noteOp(newId(), secret)] });
    const data = jpeg().toString('base64');
    await call('annotations:apply', { itemId: seedVideo().itemId, operationId: newId(), ops: [frameOp(newId(), { width: 640, height: 360, data })] });
    const lines = [log, warn, info, vi.mocked(console.error), vi.mocked(console.debug)].flatMap((m) => m.mock.calls.map((c) => c.join(' ')));
    expect(lines.some((l) => /^\[annotations\] apply ok ops=1 bytes=\d+ ms=\d+$/.test(l))).toBe(true);
    expect(lines).toContain('[annotations] apply failed code=DISK_FULL ops=1');
    for (const l of lines) {
      expect(l).not.toContain(secret);
      expect(l).not.toContain(data);
    }
  });
});

describe('annotations:image', () => {
  it('answers a frame\'s picture as base64, and NOT_FOUND for a note or an unknown id', async () => {
    const video = seedVideo();
    const id = newId();
    const bytes = jpeg();
    await call('annotations:apply', { itemId: video.itemId, operationId: newId(), ops: [frameOp(id, { width: 640, height: 360, data: bytes.toString('base64') })] });
    expect(await call('annotations:image', { annotationId: id })).toEqual({ ok: true, data: { mime: 'image/jpeg', data: bytes.toString('base64'), width: 640, height: 360 } });
    const n = noteOp();
    await call('annotations:apply', { itemId: item.itemId, operationId: newId(), ops: [n] });
    expect(await call('annotations:image', { annotationId: n.annotation.id })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(await call('annotations:image', { annotationId: newId() })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });
});

describe('annotations:exportUnsaved', () => {
  const payload = (over: Record<string, unknown> = {}) => ({
    format: 'learn-unsaved-annotations', formatVersion: 1, exportedAt: '2026-12-02T09:00:00.000Z', item: { id: item.itemId, title: '세포/신호: 개요' }, ops: [noteOp()], annotations: [], ...over,
  });

  it('asks in a sheet with the title and a default name from the stored title, then writes the JSON it was given; no temporary file stays', async () => {
    panel.answer = path.join(tmp, 'out.json');
    const input = payload();
    const r = await call('annotations:exportUnsaved', { itemId: item.itemId, payload: input });
    expect(r).toEqual({ ok: true, data: { path: panel.answer } });
    expect(JSON.parse(fs.readFileSync(panel.answer, 'utf8'))).toEqual(input);
    expect(fs.readdirSync(tmp).sort()).toEqual(['library', 'out', 'out.json']);
    expect(panel.calls).toHaveLength(1);
    expect(panel.calls[0]!.parent).toBe('MAIN');
    expect(panel.calls[0]!.options.title).toBe('저장하지 못한 필기\u00a0내보내기');
    expect(path.basename(panel.calls[0]!.options.defaultPath!)).toMatch(/^세포.신호.? 개요 저장하지 못한 필기 \d{4}-\d{2}-\d{2} \d{4}\.json$/);
    expect(path.basename(panel.calls[0]!.options.defaultPath!)).not.toMatch(/[/:]/);
    expect(panel.calls[0]!.options.filters?.[0]?.extensions).toEqual(['json']);
  });

  it('a cancelled panel answers null and writes nothing', async () => {
    expect(await call('annotations:exportUnsaved', { itemId: item.itemId, payload: payload() })).toEqual({ ok: true, data: null });
    expect(fs.readdirSync(tmp).sort()).toEqual(['library', 'out']);
  });

  it('refuses before any panel a file over 16 MiB, or one of another item', async () => {
    const big = payload({ ops: [{ op: 'update', id: newId(), expectedVersion: 1, body: { text: 'x'.repeat(200_000) } }] });
    const many = payload({ ops: Array.from({ length: 90 }, () => ({ op: 'update', id: newId(), expectedVersion: 1, body: { text: 'x'.repeat(200_000) } })) });
    expect(await call('annotations:exportUnsaved', { itemId: item.itemId, payload: many })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(await call('annotations:exportUnsaved', { itemId: newId(), payload: big })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(panel.calls).toEqual([]);
  });

  it('an item that is not in the library is NOT_FOUND before the panel', async () => {
    const other = newId();
    expect(await call('annotations:exportUnsaved', { itemId: other, payload: payload({ item: { id: other, title: 'x' } }) })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(panel.calls).toEqual([]);
  });

  it('an item purged while the panel was up is NOT_FOUND afterwards, and nothing is written', async () => {
    panel.answer = path.join(tmp, 'out.json');
    panel.hold = () => {};
    const pending = call('annotations:exportUnsaved', { itemId: item.itemId, payload: payload() });
    await vi.waitFor(() => expect(panel.calls).toHaveLength(1));
    db.pragma('foreign_keys = OFF');
    db.prepare('DELETE FROM items WHERE id = ?').run(item.itemId);
    panel.hold();
    expect(await pending).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(fs.existsSync(panel.answer)).toBe(false);
  });

  it('a folder that refuses the write answers in the export\'s words and leaves nothing', async () => {
    panel.answer = path.join(tmp, 'gone', 'out.json');
    expect(await call('annotations:exportUnsaved', { itemId: item.itemId, payload: payload() })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(fs.readdirSync(tmp).sort()).toEqual(['library', 'out']);
  });

  it('refuses a destination inside the library (its root, assets/<shard>/, staging/) as the copy export does, and writes nothing; one outside is written', async () => {
    const inside = [path.join(libraryRoot, 'x.json'), path.join(libraryRoot, 'assets', 'ab', 'abcd.json'), path.join(libraryRoot, 'staging', 'x.json')];
    for (const dst of inside) {
      panel.answer = dst;
      expect(await call('annotations:exportUnsaved', { itemId: item.itemId, payload: payload() }), dst).toMatchObject({ ok: false, code: 'VALIDATION_FAILED', message: mainStrings.exportCopy.inLibrary });
      expect(fs.existsSync(dst)).toBe(false);
    }
    // A name that is already a stored file is not replaced either.
    const stored = path.join(libraryRoot, 'assets', 'ab', 'stored');
    fs.writeFileSync(stored, 'asset');
    panel.answer = stored;
    expect(await call('annotations:exportUnsaved', { itemId: item.itemId, payload: payload() })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(fs.readFileSync(stored, 'utf8')).toBe('asset');
    expect(fs.readdirSync(path.join(libraryRoot, 'assets', 'ab'))).toEqual(['stored']);
    panel.answer = path.join(tmp, 'out', 'ok.json');
    expect(await call('annotations:exportUnsaved', { itemId: item.itemId, payload: payload() })).toEqual({ ok: true, data: { path: panel.answer } });
    expect(fs.existsSync(panel.answer)).toBe(true);
  });
});

/** A video item for the frame cases. */
function seedVideo() {
  const v = seedItem(db, { type: 'video' });
  item.revisionId = v.revisionId;
  return v;
}

void LearnError;
