import { describe, expect, it } from 'vitest';
import { newId, type PdfSpanAnchor } from '@learn/domain';
import { createScopeRegistry, guardPromptSelection, guardToolArgs, type AcpScope, type ScopeRegistry } from './scope';

const ITEM = newId();
const REVISION = newId();
const OTHER_ITEM = newId();
const OTHER_REVISION = newId();
const MSG = newId();
const INIT: Parameters<ScopeRegistry['open']>[0] = {
  conversationId: newId(), itemId: ITEM, revisionId: REVISION, sha256: 'c'.repeat(64), title: 'A paper',
  material: { kind: 'pdf', pageCount: 12, outline: { entries: [], complete: true, total: 0 }, readerPage: 0 }, bindMcpSession: true,
};
const TIME_INIT: Parameters<ScopeRegistry['open']>[0] = {
  ...INIT, material: { kind: 'time', media: 'video', durationMs: 3_130_000, readerMs: 1_100_000, track: { assetId: newId(), sha256: 'd'.repeat(64), language: 'ko', cues: 1480 } },
};
const pdf = (n: number): Parameters<ScopeRegistry['open']>[0] => ({ ...INIT, material: { kind: 'pdf', pageCount: n, outline: { entries: [], complete: true, total: 0 }, readerPage: 0 } });
const turn = (): NonNullable<AcpScope['activeTurn']> => ({ tutorMessageId: MSG, selection: null, pagesReturned: 0, cuesReturned: 0, frame: null });
const spanIn = (revisionId: string): PdfSpanAnchor => ({
  kind: 'pdf', revisionId, precision: 'span', pageIndex: 3, quads: [[0, 0, 1, 0, 0, 1, 1, 1]], coordinateSpace: 'pdf-user-space',
  text: { quote: { exact: 'q', prefix: '', suffix: '' } },
});

describe('the scope registry', () => {
  it('takes the nonce from where it is given, a random one otherwise', () => {
    let next = 'abcdefabcdef';
    const reg = createScopeRegistry({ nonce: () => next });
    expect(reg.open(INIT).nonce).toBe('abcdefabcdef');
    next = '012345012345';
    expect(reg.open(INIT).nonce).toBe('012345012345');
  });

  it('a 256-bit token per ACP session, found in constant time, gone when closed', () => {
    const reg = createScopeRegistry();
    const s = reg.open(INIT);
    expect(s.token).toMatch(/^[0-9a-f]{64}$/);
    expect(s.nonce).toMatch(/^[0-9a-f]{12}$/);
    expect(reg.find(s.token)).toBe(s);
    expect(reg.find(`${s.token.slice(0, 63)}${s.token.endsWith('0') ? '1' : '0'}`)).toBeNull();
    expect(reg.find('short')).toBeNull();
    reg.close(s.token);
    expect(reg.find(s.token)).toBeNull();
    expect(reg.open(INIT).nonce).not.toBe(s.nonce);
  });

  it('opens a scope with no turn, nothing returned yet and no MCP session; several live side by side', () => {
    const reg = createScopeRegistry();
    const a = reg.open(INIT);
    const b = reg.open({ ...INIT, conversationId: newId(), bindMcpSession: false });
    expect(a).toMatchObject({ ...INIT, activeTurn: null, mcpSessionId: null });
    expect(a.material.kind === 'pdf' && a.material.returnedPages.size).toBe(0);
    expect(b.bindMcpSession).toBe(false);
    expect(a.token).not.toBe(b.token);
    expect(reg.size()).toBe(2);
    expect(reg.find(b.token)).toBe(b);
    expect(reg.find(`${a.token}0`)).toBeNull(); // a longer token is not a prefix match
    expect(reg.find(a.token.toUpperCase())).toBeNull();
    reg.close(a.token);
    expect(reg.size()).toBe(1);
    expect(reg.find(b.token)).toBe(b);
  });

  it('closing a scope ends its turn, so a tool call still running finds no question to keep its result for', () => {
    const reg = createScopeRegistry();
    const s = reg.open(INIT);
    s.activeTurn = { ...turn(), pagesReturned: 3 };
    reg.close(s.token);
    expect(s.activeTurn).toBeNull();
    expect(reg.find(s.token)).toBeNull();
  });
});

describe('the guard', () => {
  it('refuses another item, a page outside the document and a call with no turn', () => {
    const s = createScopeRegistry().open(pdf(120));
    expect(guardToolArgs(s, 'get_context', {})).toEqual({ ok: false, code: 'NO_TURN' });
    s.activeTurn = turn();
    expect(guardToolArgs(s, 'read_pdf_pages', { from: 1, to: 120 })).toEqual({ ok: true });
    expect(guardToolArgs(s, 'read_pdf_pages', { item: OTHER_ITEM, from: 1 })).toEqual({ ok: false, code: 'OUT_OF_SCOPE' });
    expect(guardToolArgs(s, 'read_pdf_pages', { from: 121 })).toEqual({ ok: false, code: 'OUT_OF_SCOPE' });
    expect(guardToolArgs(s, 'read_pdf_pages', { from: 0 })).toEqual({ ok: false, code: 'OUT_OF_SCOPE' });
    expect(guardPromptSelection(s, { anchor: spanIn(OTHER_REVISION), text: 'q' })).toEqual({ ok: false, code: 'OUT_OF_SCOPE' });
  });

  it('lets this item through by its id, checks the end of a range too, and a call with no turn is NO_TURN whatever it asks', () => {
    const s: AcpScope = createScopeRegistry().open(pdf(120));
    expect(guardToolArgs(s, 'read_pdf_pages', { item: OTHER_ITEM, from: 500 })).toEqual({ ok: false, code: 'NO_TURN' }); // nothing to record it on
    s.activeTurn = turn();
    expect(guardToolArgs(s, 'get_context', {})).toEqual({ ok: true });
    expect(guardToolArgs(s, 'read_pdf_pages', { item: ITEM, from: 120 })).toEqual({ ok: true });
    expect(guardToolArgs(s, 'read_pdf_pages', { from: 1, to: 121 })).toEqual({ ok: false, code: 'OUT_OF_SCOPE' });
    expect(guardToolArgs(s, 'read_pdf_pages', { from: 1.5 })).toEqual({ ok: false, code: 'OUT_OF_SCOPE' });
    expect(guardPromptSelection(s, null)).toEqual({ ok: true });
    expect(guardPromptSelection(s, { anchor: spanIn(REVISION), text: 'q' })).toEqual({ ok: true });
  });
});

describe('the scope of a recording', () => {
  it('opens with its own empty set of returned cues for each ACP session, and a time scope is not a PDF one', () => {
    const reg = createScopeRegistry();
    const a = reg.open(TIME_INIT);
    const b = reg.open(TIME_INIT);
    if (a.material.kind !== 'time' || b.material.kind !== 'time') throw new Error('a time material');
    expect(a.material.returnedCues.size).toBe(0);
    a.material.returnedCues.add(`${'d'.repeat(64)}:3`);
    expect(b.material.returnedCues.size).toBe(0);
    expect(a.material).not.toHaveProperty('returnedPages');
    expect(reg.open(INIT).material).toHaveProperty('returnedPages');
  });

  it('a read must start inside the recording; to_ms only cuts, so even an unbounded one passes', () => {
    const s = createScopeRegistry().open(TIME_INIT);
    expect(guardToolArgs(s, 'read_transcript', { from_ms: 0 })).toEqual({ ok: false, code: 'NO_TURN' });
    s.activeTurn = turn();
    expect(guardToolArgs(s, 'read_transcript', { from_ms: 3_130_000 })).toEqual({ ok: false, code: 'OUT_OF_SCOPE' });
    expect(guardToolArgs(s, 'read_transcript', { from_ms: 3_130_001 })).toEqual({ ok: false, code: 'OUT_OF_SCOPE' });
    expect(guardToolArgs(s, 'read_transcript', { from_ms: 3_129_999 })).toEqual({ ok: true });
    expect(guardToolArgs(s, 'read_transcript', { from_ms: 3_129_999, to_ms: Infinity })).toEqual({ ok: true });
    expect(guardToolArgs(s, 'read_transcript', { from_ms: 0, to_ms: 99_999_999_999 })).toEqual({ ok: true });
    expect(guardToolArgs(s, 'read_transcript', { item: OTHER_ITEM, from_ms: 0 })).toEqual({ ok: false, code: 'OUT_OF_SCOPE' });
    expect(guardToolArgs(s, 'get_context', {})).toEqual({ ok: true });
    expect(guardToolArgs(s, 'get_outline', {})).toEqual({ ok: true });
  });

  it('a tool of the other kind of material is out of scope, each way', () => {
    const t = createScopeRegistry().open(TIME_INIT);
    const p = createScopeRegistry().open(pdf(120));
    t.activeTurn = turn();
    p.activeTurn = turn();
    expect(guardToolArgs(t, 'read_pdf_pages', { from: 1 })).toEqual({ ok: false, code: 'OUT_OF_SCOPE' });
    expect(guardToolArgs(p, 'read_transcript', { from_ms: 0 })).toEqual({ ok: false, code: 'OUT_OF_SCOPE' });
    // The positive controls: the same arguments on the scope they belong to.
    expect(guardToolArgs(p, 'read_pdf_pages', { from: 1 })).toEqual({ ok: true });
    expect(guardToolArgs(t, 'read_transcript', { from_ms: 0 })).toEqual({ ok: true });
  });
});
