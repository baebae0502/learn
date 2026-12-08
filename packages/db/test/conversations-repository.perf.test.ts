import { describe, expect, it } from 'vitest';
import { checkCitations, newId, nowIso, type MaterialKey, type PdfRegionAnchor, type PdfSpanAnchor } from '@learn/domain';
import { ConversationsRepository, SubtitlesRepository, type AssetRow, type BeginTurnInput, type Db, type FinishTurnInput, type ToolReadInput, type VerifiedSource } from '../src/index';
import { freshDb, seedItem } from './fixtures';
const SENT = { selection: 0, replayedTurns: 0, preamble: true } as const;

const NOW = '2026-11-10T09:31:00.000Z';

function begin(repo: ConversationsRepository, s: { itemId: string; revisionId: string }, over: Partial<BeginTurnInput> = {}) {
  return repo.beginTurn({ conversationId: null, itemId: s.itemId, revisionId: s.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 3 },
    user: { kind: 'question', text: '어텐션이 뭐야?\n둘째 줄', sent: SENT, passages: [] }, now: NOW, ...over });
}

const FINISH: FinishTurnInput = { status: 'complete', text: 'A', stopReason: 'end_turn', errorCode: null, verified: [] };

const done = (repo: ConversationsRepository, s: { revisionId: string }, id: string) => repo.finishTurn(id, { ...FINISH }, NOW);

const failed = (repo: ConversationsRepository, _s: { revisionId: string }, id: string, errorCode: 'AGENT_EXITED' | 'AGENT_LOCKDOWN' = 'AGENT_EXITED', text = '') =>
  repo.finishTurn(id, { status: 'failed', text, stopReason: null, errorCode, verified: [] }, NOW);

const count = (db: Db, sql: string) => db.prepare(sql).pluck().get() as number;

const spanAnchor = (revisionId: string): PdfSpanAnchor => ({ kind: 'pdf', revisionId, precision: 'span', pageIndex: 41, quads: [[0, 0, 1, 0, 0, 1, 1, 1]], coordinateSpace: 'pdf-user-space', text: { quote: { exact: 'q', prefix: '', suffix: '' } } });

const tool = (over: Partial<ToolReadInput> = {}): ToolReadInput => ({ tool: 'read_pdf_pages', outcome: 'ok', revisionId: null, materialKey: null, chunker: null, query: null, places: null, pageFrom: 1, pageTo: 2, msFrom: null, msTo: null, cueFrom: null, cueTo: null, trackSha256: null, duplicatePages: 0, chars: 10, errorCode: null, ms: 5, ...over });

const pg = (s: { revisionId: string }, pageIndex: number, label: string): VerifiedSource => ({ kind: 'page', key: 'A', revisionId: s.revisionId, pageIndex, para: null, chunkId: null, label });

const tm = (s: { revisionId: string }, media: 'video' | 'audio', atMs: number, startMs: number, endMs: number, label: string): Extract<VerifiedSource, { kind: 'time' }> => ({ kind: 'time', key: 'A', revisionId: s.revisionId, media, atMs, startMs, endMs, label });

const at = (n: number) => `2026-11-10T09:${String(n).padStart(2, '0')}:00.000Z`;


const SHA = 'c'.repeat(64);

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

const frame = (s: { itemId: string; revisionId: string }, atMs = 12_000) =>
  frameP(s, { atMs, image: { width: 1280, height: 720, bytes: new Uint8Array(JPEG), sha256: 'd'.repeat(64) } });

/** read_transcript joins TUTOR_TOOLS with the tool itself (Task 7), so its rows are written as the tool will write them. */

const transcriptRead = (db: Db, messageId: string, seq: number, outcome: string, from: number | null, to: number | null, sha = SHA) =>
  db.prepare(`INSERT INTO tool_reads (message_id, seq, tool, outcome, revision_id, page_from, page_to, duplicate_pages, chars, error_code, ms, created_at, ms_from, ms_to, cue_from, cue_to, track_sha256, material_key)
              VALUES (?, ?, 'read_transcript', ?, NULL, NULL, NULL, 0, 0, NULL, 1, ?, ?, ?, ?, ?, ?, 'A')`)
    .run(messageId, seq, outcome, NOW, from === null ? null : 1000, from === null ? null : 2000, from, to, from === null ? null : sha);

function seedCues(db: Db, itemId: string, spans: Array<[number, number]>, sha = SHA) {
  const asset: AssetRow = { id: newId(), sha256: sha, storageMode: 'managed', relativePath: `assets/${sha.slice(0, 2)}/${sha}`, externalPath: null, originalName: 'a.srt',
    mime: 'application/x-subrip', size: 9, availability: 'available', createdAt: nowIso(), checkedAt: nowIso() };
  new SubtitlesRepository(db).attach({ itemId, asset, assetIsNew: true, revision: { id: newId(), createdAt: nowIso() }, language: 'ko',
    cues: spans.map(([startMs, endMs], i) => ({ startMs, endMs, text: `큐 ${i}` })), createdAt: nowIso() });
}

const openedAnchors = (db: Db, conversationId: string) =>
  db.prepare(`SELECT a.kind, a.precision, a.locator_json FROM conversation_context c JOIN anchors a ON a.id = c.anchor_id WHERE c.conversation_id = ? AND c.role = 'opened_from'`)
    .all(conversationId) as Array<{ kind: string; precision: string; locator_json: string }>;

describe('ConversationsRepository: time records', () => {
  it('readUnits gives each cue once however often a read listed it, and the turn end\'s check stays fast: one window read 1,001 times, 600 cited seconds', () => {
    const db = freshDb(); const s = seedItem(db, { type: 'video' }); const repo = new ConversationsRepository(db);
    seedCues(db, s.itemId, Array.from({ length: 400 }, (_, i): [number, number] => [i * 1500, i * 1500 + 1400]));
    const t = begin(repo, s, { openedAt: { kind: 'time', ms: 0 } });
    const read = (outcome: 'ok' | 'duplicate'): ToolReadInput => tool({ tool: 'read_transcript', outcome, revisionId: s.revisionId, materialKey: 'A', pageFrom: null, pageTo: null,
      msFrom: 0, msTo: 399 * 1500 + 1400, cueFrom: 0, cueTo: 399, trackSha256: SHA, duplicatePages: outcome === 'duplicate' ? 400 : 0, chars: 0 });
    repo.addToolRead(t.tutorMessageId, read('ok'), NOW);
    // The same window again and again, every cue a duplicate: what a looping agent sends, each call cheap.
    for (let k = 0; k < 1000; k += 1) repo.addToolRead(t.tutorMessageId, read('duplicate'), NOW);
    const text = Array.from({ length: 600 }, (_, n) => `[[t${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}]]`).join(' ');
    const t0 = performance.now();
    const cues = (repo.readUnits(t.tutorMessageId).cues.get('A') ?? []);
    const check = checkCitations(text, { pages: [], cues: new Map([['A', cues]]) }, new Map([['A', { kind: 'time', durationMs: 3_600_000 }]]));
    const ms = performance.now() - t0;
    console.log('[measure] readUnits + time check, 1,001 reads × 600 cites', ms);
    expect(cues).toHaveLength(400);
    expect(new Set(cues.map((c) => c.startMs)).size).toBe(400);
    expect(cues[0]).toEqual({ startMs: 0, endMs: 1400 });
    expect(check.verified).toHaveLength(600);
    expect(ms).toBeLessThan(50);
  });
});

// ---- T1b: sessions of several materials -------------------------------------------------------------------------------

const pic = (n = 1) => ({ width: 1280, height: 720, bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, n, 0xff, 0xd9]), sha256: String(n % 10).repeat(64) });

const regionAnchor = (revisionId: string, pageIndex = 2): PdfRegionAnchor => ({ kind: 'pdf', revisionId, precision: 'region', pageIndex, quads: [[0, 0, 1, 0, 0, 1, 1, 1]], coordinateSpace: 'pdf-user-space' });

type Seeded = { itemId: string; revisionId: string };

const textP = (s: Seeded, over: Record<string, unknown> = {}) =>
  ({ kind: 'text' as const, key: 'A' as MaterialKey, revisionId: s.revisionId, anchor: spanAnchor(s.revisionId), quote: '인용', label: '42쪽', question: null, ...over });

const cuesP = (s: Seeded, media: 'video' | 'audio', over: Record<string, unknown> = {}) =>
  ({ kind: 'cues' as const, key: 'A' as MaterialKey, revisionId: s.revisionId, media, startMs: 1000, endMs: 4000, quote: '문장 하나\n문장 둘', label: '0:01–0:04', question: null, ...over });

const regionP = (s: Seeded, over: Record<string, unknown> = {}) =>
  ({ kind: 'region' as const, key: 'A' as MaterialKey, revisionId: s.revisionId, anchor: regionAnchor(s.revisionId), quote: '영역 글', label: '3쪽 영역', question: null, image: pic(2), ...over });

const frameP = (s: Seeded, over: Record<string, unknown> = {}) =>
  ({ kind: 'frame' as const, key: 'A' as MaterialKey, revisionId: s.revisionId, atMs: 12_000, decoded: { width: 1920, height: 1080 }, label: '0:12', question: null, image: pic(3), ...over });

/** The turn of the new shape: no passage, no pending material, unless told. */

function go(repo: ConversationsRepository, s: Seeded, over: Record<string, unknown> = {}, user: Record<string, unknown> = {}) {
  return repo.beginTurn({ conversationId: null, itemId: s.itemId, revisionId: s.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 3 }, materials: [],
    user: { kind: 'question', text: '질문', sent: SENT, passages: [], ...user }, now: NOW, ...over } as BeginTurnInput);
}

const pending = (...items: Seeded[]) => items.map((i, n) => ({ itemId: i.itemId, title: `자료 ${n}` }));

const keysOf = (repo: ConversationsRepository, id: string) => repo.materials(id).map((m) => m.key);





describe('ConversationsRepository: lists and search of several materials', () => {
  it('measures list, recent and search over 10,000 sessions of three materials and 40,000 sources', () => {
    const db = freshDb(); const repo = new ConversationsRepository(db);
    const items = Array.from({ length: 30 }, (_, n) => seedItem(db, { title: `자료 ${n}` }));
    const conv = db.prepare(`INSERT INTO conversations (id, item_id, agent, created_at, updated_at) VALUES (?, ?, 'fake', ?, ?)`);
    const mat = db.prepare(`INSERT INTO conversation_materials (conversation_id, key, item_id, title_snapshot, added_at) VALUES (?, ?, ?, ?, ?)`);
    const msg = db.prepare(`INSERT INTO messages (id, conversation_id, seq, role, kind, text, status, agent, created_at) VALUES (?, ?, ?, ?, ?, ?, 'complete', ?, ?)`);
    const src = db.prepare(`INSERT INTO message_sources (message_id, role, ordinal, page_index, label, quote_snapshot, material_key, passage, question) VALUES (?, 'attached', ?, ?, '1쪽', 'q', ?, 'text', ?)`);
    db.transaction(() => {
      for (let n = 0; n < 10_000; n += 1) {
        const id = newId(); const mm = newId(); const stamp = `2026-11-10T09:${String(Math.floor(n / 600) % 60).padStart(2, '0')}:${String(Math.floor(n / 10) % 60).padStart(2, '0')}.${String(n % 1000).padStart(3, '0')}Z`;
        conv.run(id, items[n % 30]!.itemId, stamp, stamp);
        for (const [k, key] of ['A', 'B', 'C'].entries()) mat.run(id, key, items[(n + k) % 30]!.itemId, '자료', stamp);
        msg.run(mm, id, 0, 'user', 'question', `질문 번호 ${n} 감자 ${n % 97}`, null, stamp);
        msg.run(newId(), id, 1, 'tutor', 'answer', '답', 'fake', stamp);
        for (let k = 0; k < 4; k += 1) src.run(mm, k, k, ['A', 'B', 'C', 'A'][k], `붙인 질문 ${k} ${n}`);
      }
    })();
    // One warm-up, then the median of five runs: one slow run on a busy host does not fail a budget the code keeps.
    const time = (label: string, fn: () => unknown) => {
      fn();
      const runs = Array.from({ length: 5 }, () => { const t0 = performance.now(); fn(); return performance.now() - t0; }).sort((a, b) => a - b);
      const ms = runs[2]!;
      console.log(`[measure] ${label}`, ms);
      return ms;
    };
    expect(repo.list(items[1]!.itemId).length).toBeGreaterThan(300);
    time('conversations list, one item of 10,000 sessions', () => repo.list(items[1]!.itemId));
    time('conversations recent, 10,000 sessions', () => repo.recent());
    const ms = time('conversations search, 10,000 sessions', () => repo.search('감자 번호'));
    expect(repo.search('감자 번호')).toHaveLength(5);
    expect(ms).toBeLessThan(60);
    // The worst cases scan every session: no hit at all, and a word only the oldest session's passage question holds.
    db.prepare(`UPDATE message_sources SET question = '맨끝낱말' WHERE message_id = (SELECT m.id FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.role = 'user' ORDER BY c.updated_at ASC, c.rowid ASC LIMIT 1) AND ordinal = 0`).run();
    const none = time('conversations search, no match over 10,000 sessions', () => repo.search('없는낱말 감자'));
    const late = time('conversations search, one late match over 10,000 sessions', () => repo.search('맨끝낱말'));
    expect(repo.search('없는낱말 감자')).toEqual([]);
    expect(repo.search('맨끝낱말')).toHaveLength(1);
    expect(none).toBeLessThan(60);
    expect(late).toBeLessThan(60);
    // A common first word (every session holds it, far more than the 200 the lookup reads first) and a later word no session holds.
    const commonThenAbsent = time('conversations search, a common first word and a later word no session holds', () => repo.search('감자 없는낱말'));
    expect(repo.search('감자 없는낱말')).toEqual([]);
    expect(repo.search('질문 감자')).toHaveLength(5); // the positive control: the common words alone find sessions
    expect(commonThenAbsent).toBeLessThan(60);
  });
});
