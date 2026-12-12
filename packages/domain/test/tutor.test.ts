import { describe, expect, expectTypeOf, it } from 'vitest';
import type { AgentsReport } from '../src/agents';
import { EventChannels } from '../src/event-channels';
import type { LearnEventMap } from '../src/events';
import type { LearnApi } from '../src/ipc';
import { Channels } from '../src/ipc-channels';
import type { Result } from '../src/result';
import {
  IMAGE_LIMITS, MATERIAL_KEYS, TUTOR_LIMITS, materialKeySchema, nextMaterialKey, passageInputSchema, passageQuestionSchema, sessionsAddMaterialInput, sessionsRemoveMaterialInput, sessionsSearchInput, isTimeSnapshot, sentScopeSchema, sessionsImageInput, sessionsRenameInput, timeSnapshotSchema, tutorAgentsInput, tutorAskInput, tutorEnvelope, TUTOR_TOOLS, tutorViewInput, tutorRetryInput, DEFAULT_TUTOR_PREFS, tutorPrefsSchema,
  type RecentSessions, type SessionIdInput, type SessionsChanged, type SessionSummary, type SessionThread, type TutorAskAnswer, type TutorAskInput, type TutorTurnEvent,
  type TutorViewInput,
} from '../src/tutor';

const ID = '3f2b8c1e-5d4a-4b6f-8a9e-1c2d3e4f5a6b';
const ID2 = '4f2b8c1e-5d4a-4b6f-8a9e-1c2d3e4f5a6b';
const reader = { pageIndex: 0, pageCount: 10, outline: [], outlineComplete: true, outlineTotal: 0 };
const ask = { itemId: ID, conversationId: null, text: 'Why?', reader };
const span = {
  kind: 'pdf', revisionId: ID2, precision: 'span', pageIndex: 0, coordinateSpace: 'pdf-user-space',
  quads: [[0, 0, 1, 0, 1, 1, 0, 1]], text: { quote: { exact: 'x', prefix: '', suffix: '' } },
};

describe('tutorAskInput', () => {
  it('takes the smallest input and a 300-entry outline', () => {
    expect(tutorAskInput.safeParse(ask).success).toBe(true);
    const outline = Array.from({ length: 300 }, (_, i) => ({ title: `t${i}`, depth: 0, pageIndex: i }));
    expect(tutorAskInput.safeParse({ ...ask, reader: { ...reader, pageCount: 300, outline, outlineTotal: 300 } }).success).toBe(true);
  });
  it('holds the reader\'s page and every outline page inside the document', () => {
    const last = { ...reader, pageIndex: 9, outline: [{ title: 'End', depth: 0, pageIndex: 9 }, { title: 'No page', depth: 0, pageIndex: null }], outlineTotal: 2 };
    expect(tutorAskInput.safeParse({ ...ask, reader: last }).success).toBe(true);
    expect(tutorAskInput.safeParse({ ...ask, reader: { ...last, pageIndex: 10 } }).success).toBe(false);
    expect(tutorAskInput.safeParse({ ...ask, reader: { ...last, outline: [{ title: 'Past', depth: 0, pageIndex: 10 }] } }).success).toBe(false);
    expect(tutorRetryInput.safeParse({ messageId: ID, itemId: ID, reader: { ...last, pageIndex: 10 } }).success).toBe(false);
  });
  it('takes passages and pending materials, each omitted is none', () => {
    const textPassage = { kind: 'text', itemId: ID, anchor: span, text: 'x' };
    const r = tutorAskInput.safeParse({ ...ask, passages: [textPassage], materials: [ID2] });
    expect(r.error?.issues).toBeUndefined();
    expect(tutorAskInput.parse(ask)).toMatchObject({ passages: [], materials: [] });
  });
  it('wants a question or a passage with its question', () => {
    const textPassage = { kind: 'text', itemId: ID, anchor: span, text: 'x' };
    expect(tutorAskInput.safeParse({ ...ask, text: '' }).success).toBe(false);
    expect(tutorAskInput.safeParse({ ...ask, text: '', passages: [textPassage] }).success).toBe(false);
    expect(tutorAskInput.safeParse({ ...ask, text: '', passages: [{ ...textPassage, question: 'What is x?' }] }).success).toBe(true);
  });
  it('holds four pictures at most', () => {
    const image = { width: 10, height: 10, data: 'AAAA' };
    const frame = { kind: 'frame', itemId: ID, atMs: 0, decodedWidth: 10, decodedHeight: 10, image };
    expect(tutorAskInput.safeParse({ ...ask, passages: [frame, frame, frame, frame] }).success).toBe(true);
    expect(tutorAskInput.safeParse({ ...ask, passages: [frame, frame, frame, frame, frame] }).success).toBe(false);
  });
  it('holds pending materials to a new session, once each and not the home', () => {
    expect(tutorAskInput.safeParse({ ...ask, materials: [ID2] }).success).toBe(true);
    expect(tutorAskInput.safeParse({ ...ask, materials: [ID] }).success).toBe(false);
    expect(tutorAskInput.safeParse({ ...ask, materials: [ID2, ID2] }).success).toBe(false);
    expect(tutorAskInput.safeParse({ ...ask, conversationId: ID2, materials: [ID2] }).success).toBe(false);
    const many = Array.from({ length: 5 }, (_, i) => `4f2b8c1e-5d4a-4b6f-8a9e-1c2d3e4f5a6${i}`);
    expect(tutorAskInput.safeParse({ ...ask, materials: many }).success).toBe(false);
  });
  it('refuses the old selection and frame fields', () => {
    expect(tutorAskInput.safeParse({ ...ask, selection: null }).success).toBe(false);
    expect(tutorAskInput.safeParse({ ...ask, frame: null }).success).toBe(false);
  });
  it('rejects what is out of bounds', () => {
    expect(tutorAskInput.safeParse({ ...ask, text: 'a'.repeat(8001) }).success).toBe(false);
    const outline = Array.from({ length: 301 }, () => ({ title: 't', depth: 0, pageIndex: 0 }));
    expect(tutorAskInput.safeParse({ ...ask, reader: { ...reader, outline } }).success).toBe(false);
    expect(tutorAskInput.safeParse({ ...ask, reader: { ...reader, pageCount: 0 } }).success).toBe(false);
    expect(tutorAskInput.safeParse({ ...ask, extra: 1 }).success).toBe(false);
  });
  it('turns an NFD question into NFC', () => {
    const r = tutorAskInput.parse({ ...ask, text: '한글'.normalize('NFD') });
    expect(r.text).toBe('한글'.normalize('NFC'));
  });
});

describe('tutorAskInput on a recording', () => {
  const time = { kind: 'time' as const, timeMs: 1_100_000, durationMs: 3_130_000, trackId: null };
  it('takes a time reader', () => {
    expect(tutorAskInput.safeParse({ ...ask, reader: time }).success).toBe(true);
    expect(tutorRetryInput.safeParse({ messageId: ID, itemId: ID, reader: time }).success).toBe(true);
    expect(tutorRetryInput.safeParse({ messageId: ID, itemId: ID, reader: { ...time, timeMs: 3_130_001 } }).success).toBe(false);
  });
});

describe('the other inputs', () => {
  it('recheck names its agent', () => {
    expect(tutorAgentsInput.safeParse({ mode: 'recheck' }).success).toBe(false);
    expect(tutorAgentsInput.safeParse({ mode: 'recheck', agent: 'claude' }).success).toBe(true);
    expect(tutorAgentsInput.safeParse({ mode: 'cached' }).success).toBe(true);
  });
  it('the view is an object that holds the view or null', () => {
    expect(tutorViewInput.safeParse({ view: null }).success).toBe(true);
    expect(tutorViewInput.safeParse({ view: { itemId: ID, conversationId: null } }).success).toBe(true);
    expect(tutorViewInput.safeParse(null).success).toBe(false);
    expect(tutorViewInput.safeParse({}).success).toBe(false);
    expect(tutorViewInput.safeParse({ itemId: ID }).success).toBe(false);
  });
  it('rename takes null and refuses blank', () => {
    expect(sessionsRenameInput.safeParse({ conversationId: ID, title: null }).success).toBe(true);
    expect(sessionsRenameInput.safeParse({ conversationId: ID, title: '  ' }).success).toBe(false);
  });
  it('retry carries the reader', () => {
    expect(tutorRetryInput.safeParse({ messageId: ID, itemId: ID, reader }).success).toBe(true);
    expect(tutorRetryInput.safeParse({ messageId: ID }).success).toBe(false);
  });
  it('the sent scope takes selection 0 to 8', () => {
    expect(sentScopeSchema.safeParse({ selection: 1, replayedTurns: 0, preamble: false }).success).toBe(true);
    expect(sentScopeSchema.safeParse({ selection: 8, replayedTurns: 0, preamble: false }).success).toBe(true);
    expect(sentScopeSchema.safeParse({ selection: 9, replayedTurns: 0, preamble: false }).success).toBe(false);
  });
  it('prefs.tutor refuses another consent version', () => {
    expect(tutorPrefsSchema.safeParse(DEFAULT_TUTOR_PREFS).success).toBe(true);
    expect(tutorPrefsSchema.safeParse({ consent: { version: 2, at: 'x' }, agent: null }).success).toBe(false);
  });
});

describe('tutorEnvelope', () => {
  const env = {
    tool: 'get_outline', item: { id: ID, title: 'T', key: 'A' }, outline: [{ title: 'a', depth: 0, page: 1, cite: '[[p1]]' }],
    returned: 1, total: 1, limited: false, next: null, provenance: { revisionId: ID2, sha256: 'ab', parser: 'pdf-text-2' },
  };
  it('takes its shape and refuses unknown fields', () => {
    expect(tutorEnvelope.safeParse(env).success).toBe(true);
    expect(tutorEnvelope.safeParse({ ...env, extra: 1 }).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...env, provenance: { ...env.provenance, extra: 1 } }).success).toBe(false);
  });
  it('holds exactly the part its tool returns', () => {
    const page = { anchor: { kind: 'pdf', revisionId: ID2, precision: 'page', pageIndex: 0 }, label: 'p1', cite: '[[p1]]', text: 'x', duplicate: false, truncated: false, paragraphs: null };
    const { outline: _o, ...base } = env;
    expect(tutorEnvelope.safeParse({ ...base, tool: 'read_pdf_pages', pages: [page] }).success).toBe(true);
    expect(tutorEnvelope.safeParse({ ...env, pages: [page] }).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...base, tool: 'read_pdf_pages' }).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...env, tool: 'get_context' }).success).toBe(false);
  });
  it('propose holds its proposal alone (its number 1–4, its kind, its label), with its material\'s item and provenance', () => {
    const { outline: _o, ...base } = env;
    const proposed = { ...base, tool: 'propose', proposal: { n: 1, kind: 'note', label: '42쪽\u00a0¶3' } };
    expect(tutorEnvelope.safeParse(proposed).success).toBe(true);
    expect(tutorEnvelope.safeParse({ ...proposed, proposal: { n: 4, kind: 'check', label: '18:20' } }).success).toBe(true);
    for (const bad of [
      { ...proposed, proposal: { n: 0, kind: 'note', label: 'x' } }, { ...proposed, proposal: { n: 5, kind: 'note', label: 'x' } }, { ...proposed, proposal: { n: 1, kind: 'memory', label: 'x' } },
      { ...proposed, proposal: { n: 1, kind: 'note', label: 'x', text: 't' } }, { ...base, tool: 'propose' }, { ...proposed, outline: [] }, { ...env, proposal: proposed.proposal },
      { ...proposed, item: undefined },
    ]) expect(tutorEnvelope.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
});

describe('the time shapes', () => {
  const snap = { kind: 'time' as const, timeMs: 1_100_000, durationMs: 3_130_000, trackId: ID };
  it('timeSnapshotSchema holds the reader\'s time inside the recording', () => {
    expect(timeSnapshotSchema.safeParse(snap).success).toBe(true);
    expect(timeSnapshotSchema.safeParse({ ...snap, timeMs: 3_130_000, trackId: null }).success).toBe(true);
    expect(isTimeSnapshot(snap)).toBe(true);
    expect(isTimeSnapshot({ pageIndex: 0, pageCount: 1, outline: [], outlineComplete: true, outlineTotal: 0 })).toBe(false);
    for (const bad of [{ timeMs: 3_130_001 }, { durationMs: 0, timeMs: 0 }, { durationMs: 86_400_001 }, { extra: 1 }, { trackId: 'nope' }, { timeMs: -1 }]) {
      expect(timeSnapshotSchema.safeParse({ ...snap, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });
  it('asks for an image of a message by its id only', () => {
    expect(sessionsImageInput.safeParse({ messageId: ID, ordinal: 0 }).success).toBe(true);
    expect(sessionsImageInput.safeParse({ messageId: ID, ordinal: 7 }).success).toBe(true);
    for (const ordinal of [8, -1, 1.5, '0']) expect(sessionsImageInput.safeParse({ messageId: ID, ordinal }).success, String(ordinal)).toBe(false);
    expect(sessionsImageInput.safeParse({ messageId: ID }).success).toBe(false);
    expect(sessionsImageInput.safeParse({ messageId: ID, ordinal: 0, extra: 1 }).success).toBe(false);
  });
  it('limits what a transcript read returns', () => {
    expect(TUTOR_LIMITS).toMatchObject({ transcriptWindowMs: 600_000, cuesPerCall: 400, cuesPerTurn: 2_000 });
    expect(IMAGE_LIMITS).toEqual({ maxSide: 1280, quality: 0.85, retryQuality: 0.7, maxBytes: 1_048_576 });
  });
  it('sentScopeSchema takes a frame sent or unsupported, and the old shape without it', () => {
    const base = { selection: 0, replayedTurns: 0, preamble: false } as const;
    expect(sentScopeSchema.safeParse(base).success).toBe(true);
    expect(sentScopeSchema.safeParse({ ...base, frame: 'sent' }).success).toBe(true);
    expect(sentScopeSchema.safeParse({ ...base, frame: 'unsupported' }).success).toBe(true);
    expect(sentScopeSchema.safeParse({ ...base, frame: 'x' }).success).toBe(false);
  });
  it('the envelope takes a context of several materials with get_context and a transcript only with its own tool', () => {
    const time = { key: 'B', kind: 'time', media: 'video', durationMs: 3_130_000, readerMs: 1_100_000, track: { language: 'ko', cues: 120 }, current: null };
    const pdf = { key: 'A', kind: 'pdf', pageCount: 10, readerPage: 2, outline: 'known' };
    const context = { onScreen: 'B', materials: [pdf, time], passages: [{ n: 1, key: 'A', label: 'page 2' }] };
    const env = {
      tool: 'get_context', item: { id: ID, title: 'T', key: 'B' }, context, returned: 1, total: 1, limited: false, next: null,
      provenance: { revisionId: ID2, sha256: 'ab', parser: 'subtitle-1' },
    };
    const r = tutorEnvelope.safeParse(env);
    expect(r.error?.issues).toBeUndefined();
    const withTime = (t: object) => ({ ...env, context: { ...context, materials: [pdf, { ...time, ...t }] } });
    expect(tutorEnvelope.safeParse(withTime({ extra: 1 })).success).toBe(false);
    expect(tutorEnvelope.safeParse(withTime({ durationMs: 86_400_001 })).success).toBe(false);
    expect(tutorEnvelope.safeParse(withTime({ readerMs: -1 })).success).toBe(false);
    expect(tutorEnvelope.safeParse(withTime({ readerMs: 86_400_001 })).success).toBe(false);
    expect(tutorEnvelope.safeParse(withTime({ durationMs: 86_400_000, readerMs: 0 })).success).toBe(true);
    // A material off screen may have no numbers yet.
    expect(tutorEnvelope.safeParse(withTime({ durationMs: null, readerMs: null })).success).toBe(true);
    expect(tutorEnvelope.safeParse({ ...env, context: { ...context, materials: [{ ...pdf, readerPage: null, outline: 'unknown' }] } }).success).toBe(true);
    expect(tutorEnvelope.safeParse({ ...env, context: { ...context, onScreen: 'a' } }).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...env, context: { ...context, passages: [{ n: 1, key: 'A', label: 'x', extra: 1 }] } }).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...env, item: { id: ID, title: 'T' } }).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...env, next: { from_ms: 600_000 } }).success).toBe(true);
    expect(tutorEnvelope.safeParse({ ...env, next: { from: 2 } }).success).toBe(true);
    expect(tutorEnvelope.safeParse({ ...env, next: { from_ms: 1, from: 2 } }).success).toBe(false);
    const { context: _c, ...base } = env;
    expect(tutorEnvelope.safeParse({ ...base, tool: 'read_pdf_pages', transcript: { text: 'x', cues: [] } }).success).toBe(false);
  });
  it('the parser says which extractor cut the text, and a page says how many paragraph blocks it came as', () => {
    const page = { anchor: { kind: 'pdf', revisionId: ID2, precision: 'page', pageIndex: 0 }, label: 'p1', cite: '[[p1]]', text: 'x', duplicate: false, truncated: false };
    const read = { tool: 'read_pdf_pages', item: { id: ID, title: 'T', key: 'A' }, returned: 1, total: 1, limited: false, next: null, provenance: { revisionId: ID2, sha256: 'ab', parser: 'pdf-text-1' } };
    expect(tutorEnvelope.safeParse({ ...read, pages: [{ ...page, paragraphs: null }] }).success).toBe(true);
    expect(tutorEnvelope.safeParse({ ...read, provenance: { ...read.provenance, parser: 'pdf-text-2' }, pages: [{ ...page, paragraphs: 400 }] }).success).toBe(true);
    expect(tutorEnvelope.safeParse({ ...read, pages: [{ ...page, paragraphs: 401 }] }).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...read, pages: [{ ...page, paragraphs: 0 }] }).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...read, pages: [page] }).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...read, provenance: { ...read.provenance, parser: 'pdf-text-3' }, pages: [{ ...page, paragraphs: null }] }).success).toBe(false);
  });
  it('search_materials returns places, no item and its own provenance; every other tool keeps its item', () => {
    expect(TUTOR_TOOLS).toEqual(['get_context', 'get_outline', 'read_pdf_pages', 'read_transcript', 'search_materials', 'propose']);
    const pageHit = { key: 'A', anchor: { kind: 'pdf', revisionId: ID2, precision: 'page', pageIndex: 41 }, label: 'p42', cite: '[[A:p42¶3]]', para: 3, text: 'x' };
    const cueHit = { key: 'B', anchor: { kind: 'video', revisionId: ID2, startMs: 1_100_000, endMs: 1_104_000 }, label: '18:20', cite: '[[B:t18:20]]', para: null, text: 'y' };
    const audioHit = { key: 'C', anchor: { kind: 'audio', revisionId: ID2, startMs: 5, endMs: 9 }, label: '0:00', cite: '[[C:t0:00]]', para: null, text: 'z' };
    const e = { tool: 'search_materials', hits: [pageHit, cueHit, audioHit], returned: 3, total: 9, limited: false, next: null, provenance: { parser: 'search-1' } };
    expect(tutorEnvelope.safeParse(e).success).toBe(true);
    expect(tutorEnvelope.safeParse({ ...e, hits: [{ ...pageHit, cite: null }] }).success).toBe(true);
    expect(tutorEnvelope.safeParse({ ...e, hits: [] }).success).toBe(true);
    // an item, a part of another tool, a missing part, a provenance of a read or of a search on another tool are all refused
    expect(tutorEnvelope.safeParse({ ...e, item: { id: ID, title: 'T', key: 'A' } }).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...e, outline: [] }).success).toBe(false);
    const { hits: _h, ...none } = e;
    expect(tutorEnvelope.safeParse(none).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...e, provenance: { revisionId: ID2, sha256: 'ab', parser: 'pdf-text-2' } }).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...e, provenance: { parser: 'search-1', extra: 1 } }).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...e, hits: Array.from({ length: 21 }, () => pageHit) }).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...e, hits: [{ ...pageHit, extra: 1 }] }).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...e, hits: [{ ...pageHit, key: 'a' }] }).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...e, hits: [{ ...pageHit, para: 0 }] }).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...e, next: { from: 2 } }).success).toBe(false);
    const read = { tool: 'get_outline', outline: [], returned: 0, total: 0, limited: false, next: null, provenance: { parser: 'search-1' } };
    expect(tutorEnvelope.safeParse(read).success).toBe(false);
    expect(tutorEnvelope.safeParse({ ...read, item: { id: ID, title: 'T', key: 'A' }, provenance: { revisionId: ID2, sha256: 'ab', parser: 'pdf-text-2' } }).success).toBe(true);
    expect(tutorEnvelope.safeParse({ ...read, provenance: { revisionId: ID2, sha256: 'ab', parser: 'pdf-text-2' } }).success).toBe(false);
  });
});

describe('the tutor and sessions over IPC (spec 12)', () => {
  it('names ten tutor channels and seven session channels, ns:verb', () => {
    expect(Channels.tutor).toEqual({
      consent: 'tutor:consent', agents: 'tutor:agents', chooseAgent: 'tutor:chooseAgent', view: 'tutor:view', warm: 'tutor:warm', ask: 'tutor:ask',
      stop: 'tutor:stop', resend: 'tutor:resend', reground: 'tutor:reground', proposal: 'tutor:proposal',
    });
    expect(Channels.sessions).toEqual({
      list: 'sessions:list', recent: 'sessions:recent', get: 'sessions:get', rename: 'sessions:rename', delete: 'sessions:delete', restore: 'sessions:restore', image: 'sessions:image',
      addMaterial: 'sessions:addMaterial', removeMaterial: 'sessions:removeMaterial', search: 'sessions:search', export: 'sessions:export',
    });
  });
  it('pushes the turn and the sessions notice on their own channels', () => {
    expect(EventChannels['tutor:turn']).toBe('evt:tutor-turn');
    expect(EventChannels['sessions:changed']).toBe('evt:sessions-changed');
    expectTypeOf<LearnEventMap['tutor:turn']>().toEqualTypeOf<TutorTurnEvent>();
    expectTypeOf<LearnEventMap['sessions:changed']>().toEqualTypeOf<SessionsChanged>();
  });
  it('LearnApi takes the schema inputs and answers what spec 12 says', () => {
    type P<F> = F extends (i: infer I) => unknown ? I : never;
    expectTypeOf<P<LearnApi['tutor']['view']>>().toEqualTypeOf<TutorViewInput>();
    expectTypeOf<P<LearnApi['tutor']['ask']>>().toEqualTypeOf<TutorAskInput>();
    expectTypeOf<ReturnType<LearnApi['tutor']['ask']>>().toEqualTypeOf<Promise<Result<TutorAskAnswer>>>();
    expectTypeOf<ReturnType<LearnApi['tutor']['agents']>>().toEqualTypeOf<Promise<Result<AgentsReport>>>();
    expectTypeOf<ReturnType<LearnApi['tutor']['reground']>>().toEqualTypeOf<Promise<Result<{ userMessageId: string; tutorMessageId: string }>>>();
    expectTypeOf<Parameters<LearnApi['sessions']['recent']>>().toEqualTypeOf<[]>();
    expectTypeOf<ReturnType<LearnApi['sessions']['recent']>>().toEqualTypeOf<Promise<Result<RecentSessions>>>();
    expectTypeOf<P<LearnApi['sessions']['get']>>().toEqualTypeOf<SessionIdInput>();
    expectTypeOf<ReturnType<LearnApi['sessions']['get']>>().toEqualTypeOf<Promise<Result<SessionThread>>>();
    expectTypeOf<ReturnType<LearnApi['sessions']['rename']>>().toEqualTypeOf<Promise<Result<SessionSummary>>>();
  });
});

describe('T1b shapes', () => {
  const REGION = {
    kind: 'pdf', revisionId: ID2, precision: 'region', pageIndex: 0, coordinateSpace: 'pdf-user-space', quads: [[0, 0, 1, 0, 1, 1, 0, 1]],
  };
  const image = { width: 10, height: 10, data: 'AAAA' };
  const text = { kind: 'text', itemId: ID, anchor: span, text: 'x' };
  const cues = { kind: 'cues', itemId: ID, trackId: ID2, fromCue: 0, toCue: 59 };
  const region = { kind: 'region', itemId: ID, anchor: REGION, text: '', image };
  const frame = { kind: 'frame', itemId: ID, atMs: 0, decodedWidth: 16_384, decodedHeight: 1, image };
  const ok = (v: unknown) => passageInputSchema.safeParse(v).success;

  it('gives each key once: the letter after the last used, null past Z', () => {
    expect(nextMaterialKey(['A'])).toBe('B');
    expect(nextMaterialKey(['A', 'B', 'D'])).toBe('E');
    expect(nextMaterialKey([...MATERIAL_KEYS])).toBeNull();
    expect(materialKeySchema.safeParse('a').success).toBe(false);
  });
  it('takes the four passage inputs and refuses their limits', () => {
    for (const p of [text, cues, region, frame]) expect(ok(p)).toBe(true);
    expect(ok({ ...text, text: 'x'.repeat(4_001) })).toBe(false);
    expect(ok({ ...cues, toCue: 60 })).toBe(false);
    expect(ok({ ...cues, fromCue: 5, toCue: 4 })).toBe(false);
    expect(ok({ ...region, text: 'x'.repeat(4_001) })).toBe(false);
    expect(ok({ ...frame, decodedWidth: 16_385 })).toBe(false);
    expect(ok({ ...text, extra: 1 })).toBe(false);
  });
  it('bounds a span anchor\'s quote and quads at the door (final review M1)', () => {
    const quad = span.quads[0]!;
    const quote = (o: Record<string, string>) => ({ ...span, text: { quote: { exact: 'x', prefix: '', suffix: '', ...o } } });
    expect(ok({ ...text, anchor: { ...span, quads: Array.from({ length: TUTOR_LIMITS.passageChars }, () => quad) } })).toBe(true);
    expect(ok({ ...text, anchor: { ...span, quads: Array.from({ length: TUTOR_LIMITS.passageChars + 1 }, () => quad) } })).toBe(false);
    for (const part of ['exact', 'prefix', 'suffix']) {
      expect(ok({ ...text, anchor: quote({ [part]: 'x'.repeat(TUTOR_LIMITS.passagesChars) }) }), `${part} at the limit`).toBe(true);
      expect(ok({ ...text, anchor: quote({ [part]: 'x'.repeat(TUTOR_LIMITS.passagesChars + 1) }) }), `${part} over`).toBe(false);
    }
  });
  it('holds a region to a region anchor', () => {
    expect(ok({ ...region, anchor: span })).toBe(false);
    expect(ok({ ...region, anchor: { ...REGION, quads: [REGION.quads[0], REGION.quads[0]] } })).toBe(false);
    expect(ok({ ...region, anchor: { ...REGION, text: { quote: { exact: 'x', prefix: '', suffix: '' } } } })).toBe(false);
  });
  it('reads a passage question as one NFC line of 1–200 characters', () => {
    expect(passageQuestionSchema.parse('  왜?  ')).toBe('왜?');
    expect(passageQuestionSchema.safeParse('a\nb').success).toBe(false);
    expect(passageQuestionSchema.safeParse('a'.repeat(201)).success).toBe(false);
    expect(passageQuestionSchema.safeParse('').success).toBe(false);
    expect(passageQuestionSchema.parse('한'.normalize('NFD'))).toBe('한');
  });
  it('reads every older sent scope and the new fields', () => {
    const base = { selection: 1, replayedTurns: 0, preamble: true };
    expect(sentScopeSchema.safeParse(base).success).toBe(true);
    expect(sentScopeSchema.safeParse({ ...base, frame: 'sent' }).success).toBe(true);
    expect(sentScopeSchema.safeParse({ ...base, passages: { text: 1, cues: 0, regions: 0, frames: 0 }, imagesUnsent: 1, materials: 2 }).success).toBe(true);
    expect(sentScopeSchema.safeParse({ ...base, selection: 9 }).success).toBe(false);
    expect(sentScopeSchema.safeParse({ ...base, materials: 0 }).success).toBe(false);
  });
  it('bounds a session search query', () => {
    expect(sessionsSearchInput.safeParse({ query: '' }).success).toBe(false);
    expect(sessionsSearchInput.safeParse({ query: 'a'.repeat(201) }).success).toBe(false);
    expect(sessionsSearchInput.safeParse({ query: 'a' }).success).toBe(true);
    expect(sessionsAddMaterialInput.safeParse({ conversationId: ID, itemId: ID2 }).success).toBe(true);
    expect(sessionsRemoveMaterialInput.safeParse({ conversationId: ID, key: 'B' }).success).toBe(true);
  });
});
