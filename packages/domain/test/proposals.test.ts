import { describe, expect, it } from 'vitest';
import { ANNOTATION_LIMITS } from '../src/annotations';
import { parseProposalAt, proposalBodySchema, proposalEditedSchema, storedProposalPlace, tutorProposalInput } from '../src/proposals';
import { savedThenDeleted } from '../src/tutor';

describe('parseProposalAt', () => {
  it('reads exactly one cite token', () => {
    expect(parseProposalAt('[[p42¶3]]')).toEqual({ cite: { key: 'A', kind: 'page', pageIndex: 41, para: 2 }, keyed: false });
    expect(parseProposalAt(' [[B:p3]] ')).toEqual({ cite: { key: 'B', kind: 'page', pageIndex: 2, para: null }, keyed: true });
    expect(parseProposalAt('[[t18:20]]')).toEqual({ cite: { key: 'A', kind: 'time', atMs: 1_100_000 }, keyed: false });
    expect(parseProposalAt('[[t1:02:03]]')).toEqual({ cite: { key: 'A', kind: 'time', atMs: 3_723_000 }, keyed: false });
  });
  it('refuses all else', () => {
    for (const s of ['[[p42]] [[p43]]', 'p42', '[[p0]]', '[[t24:00:00]]', `[[p${'1'.repeat(40)}]]`, '']) expect(parseProposalAt(s)).toBeNull();
  });
});

describe('storedProposalPlace', () => {
  const ok = (v: unknown) => storedProposalPlace.safeParse(v).success;
  it('checks the page branch', () => {
    expect(ok({ kind: 'page', pageIndex: 3, para: null, chunkId: null })).toBe(true);
    expect(ok({ kind: 'page', pageIndex: 3, para: 2, chunkId: 5 })).toBe(true);
    expect(ok({ kind: 'page', pageIndex: 3, para: null, chunkId: 5 })).toBe(false);
    expect(ok({ kind: 'page', pageIndex: 3, para: 400, chunkId: null })).toBe(false);
    expect(ok({ kind: 'page', pageIndex: 3, para: null, chunkId: null, x: 1 })).toBe(false);
  });
  it('checks the time branch (P-22)', () => {
    expect(ok({ kind: 'time', atMs: 18_500, startMs: 15_500, endMs: 18_500 })).toBe(false);
    expect(ok({ kind: 'time', atMs: 14_000, startMs: 15_000, endMs: 18_000 })).toBe(false);
    expect(ok({ kind: 'time', atMs: 15_000, startMs: 15_500, endMs: 18_500 })).toBe(true);
    expect(ok({ kind: 'time', atMs: 18_400, startMs: 15_500, endMs: 18_500 })).toBe(true);
  });
});

describe('proposalBodySchema', () => {
  it('bounds and normalises', () => {
    expect(proposalBodySchema.note.safeParse({ text: '   ' }).success).toBe(false);
    expect(proposalBodySchema.note.safeParse({ text: 'a'.repeat(2_001) }).success).toBe(false);
    expect(proposalBodySchema.check.safeParse({ question: 'q'.repeat(501), answer: 'a' }).success).toBe(false);
    expect(proposalBodySchema.check.safeParse({ question: 'q', answer: 'a'.repeat(1_001) }).success).toBe(false);
    expect(proposalBodySchema.note.parse({ text: 'é' })).toEqual({ text: 'é' });
  });
});

describe('tutorProposalInput', () => {
  const id = '3f2b8a40-5c1d-4e7a-9b6f-1a2b3c4d5e6f';
  const base = { messageId: id, ordinal: 0 };
  const ok = (v: unknown) => tutorProposalInput.safeParse(v).success;
  it('refuses the bad', () => {
    expect(ok({ ...base, action: 'dismiss', edited: { text: 'x' } })).toBe(false);
    expect(ok({ ...base, ordinal: 4, action: 'accept' })).toBe(false);
    expect(ok({ ...base, action: 'accept', edited: { text: 'a'.repeat(4_001) } })).toBe(false);
    expect(ok({ ...base, action: 'accept', edited: { text: '   ' } })).toBe(false);
    expect(ok({ ...base, action: 'accept', edited: { question: 'q', answer: '  ' } })).toBe(false);
    expect(ok({ ...base, action: 'accept', extra: 1 })).toBe(false);
  });
  it('accepts and trims', () => {
    const r = tutorProposalInput.parse({ ...base, action: 'accept', edited: { question: ' 질문 ', answer: '답' } });
    expect(r.edited).toEqual({ question: '질문', answer: '답' });
    expect(ok({ ...base, action: 'restore' })).toBe(true);
  });
});

describe('savedThenDeleted (the card\'s line and the session export agree)', () => {
  it('is an accepted proposal whose result was deleted or swept; never one still there, waiting or dismissed', () => {
    const live = { kind: 'annotation' as const, id: 'n', live: true };
    expect(savedThenDeleted({ state: 'accepted', result: { ...live, live: false } })).toBe(true);
    expect(savedThenDeleted({ state: 'accepted', result: { kind: 'card', id: 'c', live: false } })).toBe(true);
    expect(savedThenDeleted({ state: 'accepted', result: null })).toBe(true);
    expect(savedThenDeleted({ state: 'accepted', result: live })).toBe(false);
    expect(savedThenDeleted({ state: 'pending', result: null })).toBe(false);
    expect(savedThenDeleted({ state: 'dismissed', result: null })).toBe(false);
  });
});

describe('proposalEditedSchema (one shape: the IPC input and the repository read the same)', () => {
  it('a note edited up to the annotation limit, trimmed and NFC; a check question by the proposal\'s own limits; each of its kind only', () => {
    expect(proposalEditedSchema.note.parse({ text: ' e\u0301 ' })).toEqual({ text: '\u00e9' });
    expect(proposalEditedSchema.note.safeParse({ text: 'a'.repeat(ANNOTATION_LIMITS.textChars) }).success).toBe(true);
    expect(proposalEditedSchema.note.safeParse({ text: 'a'.repeat(ANNOTATION_LIMITS.textChars + 1) }).success).toBe(false);
    expect(proposalEditedSchema.note.safeParse({ text: '  ' }).success).toBe(false);
    expect(proposalEditedSchema.note.safeParse({ question: 'q', answer: 'a' }).success).toBe(false);
    expect(proposalEditedSchema.check).toBe(proposalBodySchema.check);
    // The IPC input's edited union is these two.
    for (const edited of [{ text: 'a'.repeat(ANNOTATION_LIMITS.textChars) }, { question: 'q', answer: 'a' }]) {
      expect(tutorProposalInput.safeParse({ messageId: '5f2b8c1e-5d4a-4b6f-8a9e-1c2d3e4f5a6b', ordinal: 0, action: 'accept', edited }).success, JSON.stringify(edited).slice(0, 40)).toBe(true);
    }
  });
});
