import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConversationsRepository, SubtitlesRepository, TextRepository, type Db } from '@learn/db';
import { LearnError, PDF_TEXT_EXTRACTOR_V1, extractKey, newId, tutorEnvelope, type ToolOutcome } from '@learn/domain';
import { freshDb, seedItem } from '../../../../../packages/db/test/fixtures';
import { scrubMaterial } from './boundary';
import { callPropose, type ProposeDeps, type ProposeResult } from './propose';
import { createScopeRegistry, type AcpScope, type ActiveTurn } from './scope';
import { initOf, pdfInit, timeInit } from './scope-kit';
import { callTool, type ToolDeps } from './tools';

/*
 * Spec 13.2: the propose tool's checks in order — a turn, one cite token, the material, the place verified against this answer's reads,
 * four a answer, the text — and then one proposal row on the place's shared anchor. Every call with a turn has its record, as a read does.
 */

const T0 = '2026-12-12T09:00:00.000Z';
const OTHER_ITEM = '00000000-0000-4000-8000-000000000000';
const PAGES = 60;
const PARAS = 4;
const SENT = { selection: 0, replayedTurns: 0, preamble: true } as const;
const OUTSIDE = 'This material is outside this conversation.';
const BAD = 'Invalid arguments.';
const BAD_AT = 'at must be one cite token such as [[p42]] or [[t18:20]].';
const ENDED = 'This question has ended; the result was not kept.';
const unverified = (at: string) => `Learn could not verify ${at} in this answer: read it with read_pdf_pages (or read_transcript) first, then propose again.`;
const newTurn = (tutorMessageId: string): ActiveTurn => ({ tutorMessageId, passages: [], pagesReturned: 0, cuesReturned: 0, searches: 0 });

let db: Db;
let repo: ConversationsRepository;
let text: TextRepository;
let subtitles: SubtitlesRepository;
beforeEach(() => {
  db = freshDb();
  repo = new ConversationsRepository(db);
  text = new TextRepository(db);
  subtitles = new SubtitlesRepository(db);
  vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
});

/** A page's four paragraphs; page 57 alone holds the word "zebrafish", for a search to find. */
const paraText = (p: number, k: number): string => `Page ${p + 1} paragraph ${k + 1} is about cells${p === 56 && k === 0 ? ' and zebrafish' : ''}.`;
const pageText = (p: number): string => Array.from({ length: PARAS }, (_, k) => paraText(p, k)).join('\n\n');
function rangesOf(p: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let at = 0;
  for (let k = 0; k < PARAS; k += 1) {
    out.push([at, at + paraText(p, k).length]);
    at += paraText(p, k).length + 2;
  }
  return out;
}
function job(sha: string, extractor?: string): void {
  const payload = { sha256: sha, type: 'pdf', nextPage: PAGES, pages: PAGES, chars: 100_000, truncated: false };
  db.prepare(`INSERT INTO jobs (id, kind, dedupe_key, state, attempts, error, payload_json, created_at, updated_at) VALUES (?, 'extract', ?, 'done', 1, NULL, ?, ?, ?)`)
    .run(newId(), extractKey(sha, extractor), JSON.stringify(payload), T0, T0);
}
/** v2's run done: its paragraph rows for every page. */
function paragraphsIn(sha: string): void {
  job(sha);
  const insert = db.prepare('INSERT INTO extracted_chunks (sha256, page_index, chunk_index, char_from, char_to, chunker) VALUES (?, ?, ?, ?, ?, ?)');
  for (let p = 0; p < PAGES; p += 1) rangesOf(p).forEach(([from, to], k) => insert.run(sha, p, k, from, to, 'pdf-para-1'));
}
/** A document's page rows, with v2's paragraphs or with v1's text only. */
function seedDoc(sha: string, o: { v2?: boolean } = {}): void {
  const insert = db.prepare('INSERT INTO page_texts (sha256, page_index, text) VALUES (?, ?, ?)');
  for (let p = 0; p < PAGES; p += 1) insert.run(sha, p, pageText(p));
  if (o.v2 === false) job(sha, PDF_TEXT_EXTRACTOR_V1);
  else paragraphsIn(sha);
}
const chunkIdOf = (sha: string, pageIndex: number, index: number): number =>
  db.prepare('SELECT id FROM extracted_chunks WHERE sha256 = ? AND page_index = ? AND chunk_index = ?').pluck().get(sha, pageIndex, index) as number;

interface Rig { scope: AcpScope; tutorMessageId: string; items: Array<{ itemId: string; revisionId: string; sha: string }> }
/** One document A (or A and B), its first answer streaming, and the ACP session's scope on it (`scopeRevision`: a scope that read another revision). */
function pdfRig(o: { v2?: boolean; two?: boolean; scopeRevision?: string } = {}): Rig {
  const a = seedItem(db, { title: 'Cells' });
  const b = o.two ? seedItem(db, { title: 'Signals' }) : null;
  seedDoc(a.asset.sha256, o);
  if (b) seedDoc(b.asset.sha256, o);
  const t = repo.beginTurn({
    conversationId: null, itemId: a.itemId, revisionId: a.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 0 },
    materials: b ? [{ itemId: b.itemId, title: 'Signals' }] : [], user: { kind: 'question', text: '정리해 주세요', sent: SENT, passages: [] }, now: T0,
  });
  const init = [pdfInit('A', { itemId: a.itemId, revisionId: o.scopeRevision ?? a.revisionId, sha256: a.asset.sha256, title: 'Cells', pageCount: PAGES, readerPage: 41 })];
  if (b) init.push(pdfInit('B', { itemId: b.itemId, revisionId: b.revisionId, sha256: b.asset.sha256, title: 'Signals', pageCount: PAGES, readerPage: null }));
  const scope = createScopeRegistry().open(initOf(init, { conversationId: t.conversationId }));
  scope.activeTurn = newTurn(t.tutorMessageId);
  const items = [{ itemId: a.itemId, revisionId: a.revisionId, sha: a.asset.sha256 }, ...(b ? [{ itemId: b.itemId, revisionId: b.revisionId, sha: b.asset.sha256 }] : [])];
  return { scope, tutorMessageId: t.tutorMessageId, items };
}

const TRACK = 'e'.repeat(64);
/** lecture-60s.ko.srt's shape: cues on whole seconds to 0:15, then one of 0:15.5–0:18.5. */
const CUES = [[0, 3000], [3000, 6000], [6000, 9000], [9000, 12_000], [12_000, 15_000], [15_500, 18_500], [18_500, 21_000]].map(([startMs, endMs], i) => ({ startMs: startMs!, endMs: endMs!, text: `문장 ${i + 1}` }));
function timeRig(): Rig {
  const v = seedItem(db, { type: 'video', title: 'Lecture' });
  const asset = {
    id: newId(), sha256: TRACK, storageMode: 'managed', relativePath: `assets/ee/${TRACK}`, externalPath: null, originalName: 'lecture.ko.srt',
    mime: 'application/x-subrip', size: 9, availability: 'available', createdAt: T0, checkedAt: T0,
  } as const;
  subtitles.attach({ itemId: v.itemId, asset, assetIsNew: true, revision: { id: newId(), createdAt: T0 }, language: 'ko', cues: CUES, createdAt: T0 });
  const t = repo.beginTurn({
    conversationId: null, itemId: v.itemId, revisionId: v.revisionId, agent: 'fake', openedAt: { kind: 'time', ms: 0 },
    user: { kind: 'question', text: '정리해 주세요', sent: SENT, passages: [] }, now: T0,
  });
  const scope = createScopeRegistry().open(initOf([timeInit('A', {
    itemId: v.itemId, revisionId: v.revisionId, sha256: v.asset.sha256, title: 'Lecture', media: 'video', durationMs: 60_000, readerMs: 0,
    track: { assetId: asset.id, sha256: TRACK, language: 'ko', cues: CUES.length },
  })], { conversationId: t.conversationId }));
  scope.activeTurn = newTurn(t.tutorMessageId);
  return { scope, tutorMessageId: t.tutorMessageId, items: [{ itemId: v.itemId, revisionId: v.revisionId, sha: v.asset.sha256 }] };
}

const toolDeps = (): ToolDeps => ({ text, search: text, cues: subtitles, prioritize: () => {}, delay: async () => {}, now: () => 0 });
/** A read or a search as main makes it: the tool, then its record on the answer (call.ts). */
async function read(r: Rig, name: 'read_pdf_pages' | 'read_transcript' | 'search_materials', args: Record<string, unknown>) {
  const out = await callTool(r.scope, name, args, toolDeps());
  expect(out.read, `${name} ${JSON.stringify(args)}`).not.toBeNull();
  repo.addToolRead(r.tutorMessageId, out.read!, T0);
  return out;
}
const deps = (over: Partial<ReturnType<ProposeDeps['conversations']>> = {}): ProposeDeps => ({
  tools: { text, now: () => 0 }, conversations: () => Object.assign(Object.create(repo) as ConversationsRepository, over), nowIso: () => T0,
});
const propose = (r: Rig, args: unknown, d: ProposeDeps = deps()): ProposeResult => callPropose(r.scope, args, d);
const note = (at: string, extra: Record<string, unknown> = {}) => ({ kind: 'note', at, text: '세포막은 두 겹의 지질입니다', ...extra });
/** What the record says, in brief. */
const told = (p: ProposeResult): [ToolOutcome | undefined, string | null | undefined, string | null | undefined] => [p.read?.outcome, p.read?.errorCode, p.read?.materialKey];

describe('callPropose: the checks, in order', () => {
  it('no question being answered: the outside text, and nothing to record it on', () => {
    const r = pdfRig();
    r.scope.activeTurn = null;
    expect(propose(r, note('[[p42]]'))).toEqual({ isError: true, text: OUTSIDE, envelope: null, read: null, proposal: null });
  });

  it('arguments that do not read, or an at that is not one cite token, fail as BAD_ARGS; no proposal is written', () => {
    const r = pdfRig();
    for (const [args, says] of [
      [note('42'), BAD_AT], [note('[[p42]] [[p43]]'), BAD_AT], [note('see [[p42]]'), BAD_AT], [note('[[x42]]'), BAD_AT],
      [{ kind: 'note', at: '[[p42]]' }, BAD], [{ kind: 'check', at: '[[p42]]', question: '무엇입니까?' }, BAD], [{ kind: 'check', at: '[[p42]]', answer: '정답' }, BAD],
      [note(''), BAD], [{ ...note('[[p42]]'), kind: 'memory' }, BAD], [note('[[p42]]', { material: 'a' }), BAD], ['[[p42]]', BAD], [undefined, BAD],
    ] as const) {
      const p = propose(r, args);
      expect([p.isError, p.text, p.envelope, p.proposal], JSON.stringify(args)).toEqual([true, says, null, null]);
      expect(p.read, JSON.stringify(args)).toMatchObject({ tool: 'propose', outcome: 'failed', errorCode: 'BAD_ARGS', materialKey: null, revisionId: null, chars: 0 });
    }
    expect(repo.proposals(r.tutorMessageId)).toEqual([]);
  });

  it('a keyed token and a material that names another are BAD_ARGS; the same key given twice is the place', async () => {
    const r = pdfRig({ two: true });
    await read(r, 'read_pdf_pages', { material: 'B', from: 1 });
    const p = propose(r, note('[[B:p1]]', { material: 'A' }));
    expect([p.text, ...told(p)]).toEqual([BAD, 'failed', 'BAD_ARGS', null]);
    // A token's key and an item of another material disagree too.
    expect(told(propose(r, note('[[B:p1]]', { item: r.items[0]!.itemId })))).toEqual(['failed', 'BAD_ARGS', null]);
    // Positive control: the key the token carries, named again.
    expect(told(propose(r, note('[[B:p1]]', { material: 'B' })))).toEqual(['ok', null, 'B']);
  });

  it('a key the scope does not hold and an item of no material of it are OUT_OF_SCOPE, refused', () => {
    const r = pdfRig();
    for (const args of [note('[[Z:p1]]'), note('[[p1]]', { item: OTHER_ITEM }), note('[[p1]]', { material: 'B' })]) {
      const p = propose(r, args);
      expect([p.isError, p.text, p.proposal, ...told(p)], JSON.stringify(args)).toEqual([true, OUTSIDE, null, 'refused', 'OUT_OF_SCOPE', null]);
    }
    expect(repo.proposals(r.tutorMessageId)).toEqual([]);
  });

  it('a page this answer did not read, or one only a search found, is refused UNVERIFIED_PLACE with the spec\'s words; read, it is a card', async () => {
    const r = pdfRig();
    const p = propose(r, note('[[p57]]'));
    expect([p.isError, p.text, p.envelope, p.proposal]).toEqual([true, unverified('[[p57]]'), null, null]);
    expect(p.read).toMatchObject({ tool: 'propose', outcome: 'refused', errorCode: 'UNVERIFIED_PLACE', materialKey: 'A', revisionId: r.items[0]!.revisionId });
    // A search is a lead: the page it found and the paragraph token it gave are not reads.
    const found = await read(r, 'search_materials', { query: 'zebrafish' });
    expect(found.envelope!.hits!.map((h) => h.cite)).toEqual(['[[p57¶1]]']);
    for (const at of ['[[p57]]', '[[p57¶1]]', '[[A:p57]]']) expect([propose(r, note(at)).text, ...told(propose(r, note(at)))], at).toEqual([unverified(at), 'refused', 'UNVERIFIED_PLACE', 'A']);
    // A page past the document's end is no place of it.
    expect(told(propose(r, note('[[p61]]')))).toEqual(['refused', 'UNVERIFIED_PLACE', 'A']);
    expect(repo.proposals(r.tutorMessageId)).toEqual([]);
    await read(r, 'read_pdf_pages', { from: 57 });
    expect(told(propose(r, note(' [[p57]] ')))).toEqual(['ok', null, 'A']);
  });

  it('a page read in an earlier answer of the session is not read in this one: refused, until this answer reads it (a duplicate counts)', async () => {
    const r = pdfRig();
    await read(r, 'read_pdf_pages', { from: 42 });
    expect(told(propose(r, note('[[p42]]')))).toEqual(['ok', null, 'A']);
    repo.finishTurn(r.tutorMessageId, { status: 'complete', text: '답', stopReason: 'end_turn', errorCode: null, verified: [] }, T0);
    // The next question of the same session, on the same ACP session (its pages returned stay returned).
    const next = repo.beginTurn({
      conversationId: r.scope.conversationId, itemId: r.items[0]!.itemId, revisionId: r.items[0]!.revisionId, agent: 'fake', openedAt: { kind: 'page', pageIndex: 41 },
      user: { kind: 'question', text: '하나 더', sent: SENT, passages: [] }, now: T0,
    });
    r.scope.activeTurn = newTurn(next.tutorMessageId);
    const second: Rig = { ...r, tutorMessageId: next.tutorMessageId };
    const p = propose(second, note('[[p42]]'));
    expect([p.text, ...told(p)]).toEqual([unverified('[[p42]]'), 'refused', 'UNVERIFIED_PLACE', 'A']);
    expect(repo.proposals(next.tutorMessageId)).toEqual([]);
    const again = await read(second, 'read_pdf_pages', { from: 42 });
    expect(again.read).toMatchObject({ outcome: 'duplicate' });
    expect(propose(second, note('[[p42]]')).proposal).toMatchObject({ ordinal: 0, label: '42쪽' });
  });

  it('a paragraph of a page read without its marks is refused; the page itself is not', async () => {
    const r = pdfRig({ v2: false });
    await read(r, 'read_pdf_pages', { from: 42 });
    // The paragraphs arrive after the read: the file has them now, but the page went to the agent without its marks.
    paragraphsIn(r.items[0]!.sha);
    expect(text.paragraphs(r.items[0]!.sha, 41)).toHaveLength(PARAS);
    const p = propose(r, note('[[p42¶3]]'));
    expect([p.text, ...told(p)]).toEqual([unverified('[[p42¶3]]'), 'refused', 'UNVERIFIED_PLACE', 'A']);
    expect(propose(r, note('[[p42]]')).proposal).toMatchObject({ place: { kind: 'page', pageIndex: 41, para: null, paragraph: null }, label: '42쪽' });
  });

  it('a paragraph of a page read with its marks: the place names the paragraph and its stored row, the label has both', async () => {
    const r = pdfRig();
    await read(r, 'read_pdf_pages', { from: 42 });
    const p = propose(r, note('[[p42¶3]]'));
    expect(told(p)).toEqual(['ok', null, 'A']);
    const [from, to] = rangesOf(41)[2]!;
    expect(p.proposal).toMatchObject({
      kind: 'note', key: 'A', label: '42쪽 ¶3', place: { kind: 'page', pageIndex: 41, para: 2, paragraph: { from, to, head: [...paraText(41, 2)].slice(0, 16).join('') } },
      revisionId: r.items[0]!.revisionId, anchorId: expect.any(String),
    });
    expect(JSON.parse(db.prepare('SELECT place_json FROM message_proposals WHERE message_id = ?').pluck().get(r.tutorMessageId) as string))
      .toEqual({ kind: 'page', pageIndex: 41, para: 2, chunkId: chunkIdOf(r.items[0]!.sha, 41, 2) });
    // The token as the tool wrote it with spaces is the same place.
    expect(propose(r, note('[[p42 ¶ 3]]')).proposal).toMatchObject({ ordinal: 1, label: '42쪽 ¶3', place: { para: 2 } });
  });

  it('a time: the cue read in this answer, labelled by the recording\'s length; unread, it is refused', async () => {
    const r = timeRig();
    expect(told(propose(r, note('[[t0:12]]')))).toEqual(['refused', 'UNVERIFIED_PLACE', 'A']);
    await read(r, 'read_transcript', { from_ms: 0, to_ms: 30_000 });
    const p = propose(r, note('[[t0:12]]'));
    expect(p.text).toBe('Proposed a note on 0:12 (card 1 of this answer). The user decides whether to save it.');
    expect(p.proposal).toMatchObject({ ordinal: 0, kind: 'note', key: 'A', label: '0:12', place: { kind: 'time', atMs: 12_000, startMs: 12_000 }, revisionId: r.items[0]!.revisionId });
    expect(p.envelope).toMatchObject({ tool: 'propose', proposal: { n: 1, kind: 'note', label: '0:12' }, provenance: { revisionId: r.items[0]!.revisionId, sha256: r.items[0]!.sha, parser: 'subtitle-1' } });
    // Inside the window read (0:00–0:30) but on no cue (the last ends at 0:21), and past the recording's minute: neither is a place.
    for (const at of ['[[t0:25]]', '[[t1:05]]', '[[t59:00]]']) {
      const q = propose(r, note(at));
      expect([q.text, ...told(q)], at).toEqual([unverified(at), 'refused', 'UNVERIFIED_PLACE', 'A']);
    }
    expect(repo.proposals(r.tutorMessageId)).toHaveLength(1);
  });

  it('[[t0:15]] after reading the cue of 0:15.5–0:18.5 is a time place on that cue: the cited second and the cue both kept', async () => {
    const r = timeRig();
    await read(r, 'read_transcript', { from_ms: 0, to_ms: 30_000 });
    const p = propose(r, { kind: 'check', at: '[[t0:15]]', question: '이 문장은 무엇을 말합니까?', answer: '세포막' });
    expect(p.proposal).toMatchObject({ kind: 'check', label: '0:15', place: { kind: 'time', atMs: 15_000, startMs: 15_500 } });
    expect(JSON.parse(db.prepare('SELECT place_json FROM message_proposals WHERE message_id = ?').pluck().get(r.tutorMessageId) as string))
      .toEqual({ kind: 'time', atMs: 15_000, startMs: 15_500, endMs: 18_500 });
  });

  it('a session of several materials: [[B:p3]] is B\'s, and so is a keyless token with material B; the result names the material', async () => {
    const r = pdfRig({ two: true });
    await read(r, 'read_pdf_pages', { material: 'B', from: 3 });
    const p = propose(r, note('[[B:p3]]'));
    expect(p.text).toBe('Proposed a note on material B, page 3 (card 1 of this answer). The user decides whether to save it.');
    expect(p.proposal).toMatchObject({ key: 'B', revisionId: r.items[1]!.revisionId, place: { kind: 'page', pageIndex: 2 } });
    expect(p.read).toMatchObject({ outcome: 'ok', materialKey: 'B', revisionId: r.items[1]!.revisionId });
    expect(p.envelope).toMatchObject({ item: { id: r.items[1]!.itemId, key: 'B' } });
    expect(propose(r, note('[[p3]]', { material: 'B' })).proposal).toMatchObject({ ordinal: 1, key: 'B' });
    // A keyless token with no material is A's, which this answer did not read at page 3.
    expect(told(propose(r, note('[[p3]]')))).toEqual(['refused', 'UNVERIFIED_PLACE', 'A']);
  });

  it('a fifth proposal of one answer is refused PROPOSAL_BUDGET', async () => {
    const r = pdfRig();
    await read(r, 'read_pdf_pages', { from: 40, to: 44 });
    for (const n of [40, 41, 42, 43]) expect(propose(r, note(`[[p${n}]]`)).proposal?.ordinal).toBe(n - 40);
    const p = propose(r, note('[[p44]]'));
    expect([p.isError, p.text, p.proposal, ...told(p)]).toEqual([true, 'This answer already has 4 proposals.', null, 'refused', 'PROPOSAL_BUDGET', 'A']);
    expect(repo.proposals(r.tutorMessageId)).toHaveLength(4);
  });

  it('the repository\'s count decides when the answer filled up between the check and the write: the same refusal', async () => {
    const r = pdfRig();
    await read(r, 'read_pdf_pages', { from: 40, to: 44 });
    for (const n of [40, 41, 42, 43]) propose(r, note(`[[p${n}]]`));
    const p = propose(r, note('[[p44]]'), deps({ proposals: () => [] }));
    expect([p.text, ...told(p)]).toEqual(['This answer already has 4 proposals.', 'refused', 'PROPOSAL_BUDGET', 'A']);
  });

  it('a text that is only blanks is BAD_ARGS once it is trimmed', async () => {
    const r = pdfRig();
    await read(r, 'read_pdf_pages', { from: 42 });
    for (const args of [note('[[p42]]', { text: ' \n\t ' }), { kind: 'check', at: '[[p42]]', question: '  ', answer: '정답' }, { kind: 'check', at: '[[p42]]', question: '무엇?', answer: '　' }]) {
      const p = propose(r, args);
      expect([p.text, ...told(p)], JSON.stringify(args)).toEqual([BAD, 'failed', 'BAD_ARGS', null]);
    }
    expect(repo.proposals(r.tutorMessageId)).toEqual([]);
  });
});

describe('callPropose: a card', () => {
  it('the result text, the envelope, the record with the text\'s length, and the proposal with its ordinal', async () => {
    const r = pdfRig();
    await read(r, 'read_pdf_pages', { from: 42 });
    const [item] = r.items;
    const noteText = ' 세포막은 é 두 겹의 지질입니다\n둘째 줄 ';
    const p = propose(r, note('[[p42¶3]]', { text: noteText }));
    expect(p.isError).toBe(false);
    expect(p.text).toBe('Proposed a note on page 42 ¶3 (card 1 of this answer). The user decides whether to save it.');
    expect(p.envelope).toEqual({
      tool: 'propose', item: { id: item!.itemId, title: `<<<LEARN-MATERIAL ${r.scope.nonce} title>>>\n${scrubMaterial('Cells', r.scope.nonce)}\n<<<END LEARN-MATERIAL ${r.scope.nonce}>>>`, key: 'A' },
      proposal: { n: 1, kind: 'note', label: '42쪽 ¶3' }, returned: 1, total: 1, limited: false, next: null,
      provenance: { revisionId: item!.revisionId, sha256: item!.sha, parser: 'pdf-text-2' },
    });
    expect(tutorEnvelope.parse(p.envelope)).toEqual(p.envelope);
    const stored = noteText.normalize('NFC').trim();
    expect(p.read).toEqual({
      tool: 'propose', outcome: 'ok', revisionId: item!.revisionId, materialKey: 'A', chunker: null, query: null, places: null, pageFrom: null, pageTo: null,
      msFrom: null, msTo: null, cueFrom: null, cueTo: null, trackSha256: null, duplicatePages: 0, chars: stored.length, errorCode: null, ms: 0,
    });
    expect(p.proposal).toMatchObject({ ordinal: 0, kind: 'note', note: { text: stored }, check: null, state: 'pending', result: null });
    expect(repo.proposals(r.tutorMessageId)).toEqual([p.proposal]);
    // The record goes into tool_reads as every read does.
    expect(repo.addToolRead(r.tutorMessageId, p.read!, T0)).toMatchObject({ tool: 'propose', outcome: 'ok', key: 'A', errorCode: null });

    const q = propose(r, { kind: 'check', at: '[[p42]]', question: ' 세포막은 무엇으로 되어 있습니까? ', answer: '두 겹의 지질' });
    expect(q.text).toBe('Proposed a check question on page 42 (card 2 of this answer). The user decides whether to save it.');
    expect(q.envelope).toMatchObject({ proposal: { n: 2, kind: 'check', label: '42쪽' } });
    expect(q.read).toMatchObject({ outcome: 'ok', chars: '세포막은 무엇으로 되어 있습니까?'.length + '두 겹의 지질'.length });
    expect(q.proposal).toMatchObject({ ordinal: 1, kind: 'check', note: null, check: { question: '세포막은 무엇으로 되어 있습니까?', answer: '두 겹의 지질' } });
    // The other kind's fields are dropped, as an unknown field is.
    expect(propose(r, note('[[p42]]', { question: 'x', answer: 'y' })).proposal).toMatchObject({ ordinal: 2, kind: 'note', check: null });
  });
});

describe('callPropose: what is left when the question ends', () => {
  it('the turn changes just before the write: nothing is written or recorded', async () => {
    const r = pdfRig();
    await read(r, 'read_pdf_pages', { from: 42 });
    const p = propose(r, note('[[p42]]'), deps({ proposals: (id) => { r.scope.activeTurn = newTurn(newId()); return repo.proposals(id); } }));
    expect(p).toEqual({ isError: true, text: ENDED, envelope: null, read: null, proposal: null });
    expect(repo.proposals(r.tutorMessageId)).toEqual([]);
  });

  it('the answer ended (the repository finds no streaming answer to put it on): as ended, nothing left', async () => {
    const r = pdfRig();
    await read(r, 'read_pdf_pages', { from: 42 });
    repo.finishTurn(r.tutorMessageId, { status: 'complete', text: '답', stopReason: 'end_turn', errorCode: null, verified: [] }, T0);
    expect(propose(r, note('[[p42]]'))).toEqual({ isError: true, text: ENDED, envelope: null, read: null, proposal: null });
    expect(repo.proposals(r.tutorMessageId)).toEqual([]);
  });

  it('the repository refuses a place its session\'s material does not own (the scope read another file\'s revision): refused OUT_OF_SCOPE, recorded, a fixed log tag', async () => {
    const other = seedItem(db, { title: 'Another file' });
    const r = pdfRig({ scopeRevision: other.revisionId });
    await read(r, 'read_pdf_pages', { from: 42 });
    const p = propose(r, note('[[p42]]'));
    expect([p.isError, p.text, p.envelope, p.proposal, ...told(p)]).toEqual([true, OUTSIDE, null, null, 'refused', 'OUT_OF_SCOPE', 'A']);
    expect(p.read).toMatchObject({ revisionId: other.revisionId });
    expect(repo.proposals(r.tutorMessageId)).toEqual([]);
    expect(vi.mocked(console.info).mock.calls.map((c) => c[0])).toEqual(['[tutor] propose-misfit']);
    // Positive control: the same call on a scope of the session's own revision is a card.
    const own = pdfRig();
    await read(own, 'read_pdf_pages', { from: 42 });
    expect(propose(own, note('[[p42]]')).proposal).toMatchObject({ ordinal: 0 });
  });

  it('any other failure of the write is not the agent\'s to read: it goes up as an error (the server answers -32603), and nothing is written', async () => {
    const r = pdfRig();
    await read(r, 'read_pdf_pages', { from: 42 });
    const sqlite = Object.assign(new Error('database disk image is malformed'), { name: 'SqliteError', code: 'SQLITE_CORRUPT' });
    for (const thrown of [sqlite, new LearnError('INTERNAL', '안쪽 오류'), new LearnError('VERSION_CONFLICT', '다른 곳에서 바뀐 제안입니다.')]) {
      expect(() => propose(r, note('[[p42]]'), deps({ addProposal: () => { throw thrown; } })), thrown.message).toThrow(thrown);
    }
    expect(repo.proposals(r.tutorMessageId)).toEqual([]);
  });

  it('the repository\'s refusal of the place (the session no longer fits it) is a refusal the agent reads and the record keeps, never a throw', async () => {
    const r = pdfRig();
    await read(r, 'read_pdf_pages', { from: 42 });
    const p = propose(r, note('[[p42]]'), deps({ addProposal: () => { throw new LearnError('VALIDATION_FAILED', '이 자료에 맞지 않는 자리입니다.'); } }));
    expect([p.isError, p.text, p.envelope, p.proposal, ...told(p)]).toEqual([true, OUTSIDE, null, null, 'refused', 'OUT_OF_SCOPE', 'A']);
    // What it was handed: the place and its anchor agree on the page (the repository refuses them apart).
    let handed: unknown = null;
    propose(r, note('[[p42]]'), deps({ addProposal: (input, now) => { handed = input; return repo.addProposal(input, now); } }));
    expect(handed).toEqual({
      messageId: r.tutorMessageId, kind: 'note', key: 'A', label: '42쪽', body: { text: '세포막은 두 겹의 지질입니다' },
      place: { kind: 'page', pageIndex: 41, para: null, chunkId: null }, anchor: { kind: 'page', revisionId: r.items[0]!.revisionId, pageIndex: 41 },
    });
  });

  it('a time place hands the same cue start and end to the place and to the anchor', async () => {
    const r = timeRig();
    await read(r, 'read_transcript', { from_ms: 0, to_ms: 30_000 });
    let handed: unknown = null;
    propose(r, note('[[t0:15]]'), deps({ addProposal: (input, now) => { handed = input; return repo.addProposal(input, now); } }));
    expect(handed).toMatchObject({
      label: '0:15', place: { kind: 'time', atMs: 15_000, startMs: 15_500, endMs: 18_500 }, anchor: { kind: 'time', media: 'video', revisionId: r.items[0]!.revisionId, startMs: 15_500, endMs: 18_500 },
    });
  });
});
