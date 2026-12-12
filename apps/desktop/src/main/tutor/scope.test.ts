import { describe, expect, it } from 'vitest';
import { newId } from '@learn/domain';
import { createScopeRegistry, guardToolArgs, scopeKeys, toolsOf, type AcpScope, type ActiveTurn } from './scope';
import { initOf, pdfInit, timeInit } from './scope-kit';

const MSG = newId();
const OTHER_ITEM = newId();
const turn = (): ActiveTurn => ({ tutorMessageId: MSG, passages: [], pagesReturned: 0, cuesReturned: 0, searches: 0 });

const A = pdfInit('A', { pageCount: 120 });
const B = timeInit('B', { durationMs: 3_130_000 });
const C = pdfInit('C', { pageCount: 12 });
const single = (m = A) => initOf([m]);
const several = () => initOf([A, B, C], { onScreen: 'B' });

describe('the scope registry', () => {
  it('takes the nonce from where it is given, a random one otherwise', () => {
    let next = 'abcdefabcdef';
    const reg = createScopeRegistry({ nonce: () => next });
    expect(reg.open(single()).nonce).toBe('abcdefabcdef');
    next = '012345012345';
    expect(reg.open(single()).nonce).toBe('012345012345');
  });

  it('a 256-bit token per ACP session, found in constant time, gone when closed', () => {
    const reg = createScopeRegistry();
    const s = reg.open(single());
    expect(s.token).toMatch(/^[0-9a-f]{64}$/);
    expect(s.nonce).toMatch(/^[0-9a-f]{12}$/);
    expect(reg.find(s.token)).toBe(s);
    expect(reg.find(`${s.token.slice(0, 63)}${s.token.endsWith('0') ? '1' : '0'}`)).toBeNull();
    expect(reg.find('short')).toBeNull();
    reg.close(s.token);
    expect(reg.find(s.token)).toBeNull();
    expect(reg.open(single()).nonce).not.toBe(s.nonce);
  });

  it('opens a scope with no turn, nothing returned yet and no MCP session; several live side by side', () => {
    const reg = createScopeRegistry();
    const a = reg.open(single());
    const b = reg.open({ ...single(), conversationId: newId(), bindMcpSession: false });
    expect(a).toMatchObject({ activeTurn: null, mcpSessionId: null, onScreen: 'A' });
    const m = a.materials.get('A')!;
    expect(m).toMatchObject({ key: 'A', itemId: A.itemId, revisionId: A.revisionId, sha256: A.sha256, title: A.title });
    expect(m.material.kind === 'pdf' && m.material.returnedPages.size).toBe(0);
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
    const s = reg.open(single());
    s.activeTurn = { ...turn(), pagesReturned: 3 };
    reg.close(s.token);
    expect(s.activeTurn).toBeNull();
    expect(reg.find(s.token)).toBeNull();
  });

  it('each material has its own set of returned pages or cues, for each ACP session', () => {
    const reg = createScopeRegistry();
    const a = reg.open(several());
    const b = reg.open(several());
    const time = a.materials.get('B')!.material;
    const pdf = a.materials.get('A')!.material;
    if (time.kind !== 'time' || pdf.kind !== 'pdf') throw new Error('a recording and a document');
    time.returnedCues.add(`${'d'.repeat(64)}:3`);
    pdf.returnedPages.set(4, null);
    const other = b.materials.get('B')!.material;
    expect(other.kind === 'time' && other.returnedCues.size).toBe(0);
    expect(b.materials.get('A')!.material.kind === 'pdf' && (b.materials.get('A')!.material as { returnedPages: Map<number, unknown> }).returnedPages.size).toBe(0);
    expect(time).not.toHaveProperty('returnedPages');
    expect(pdf).not.toHaveProperty('returnedCues');
    expect(a.materials.get('C')!.material.kind === 'pdf' && (a.materials.get('C')!.material as { returnedPages: Map<number, unknown> }).returnedPages.size).toBe(0);
  });

  it('refuses a scope of no material, of more than five, of a key given twice, and of an on-screen key it does not hold', () => {
    const reg = createScopeRegistry();
    expect(() => reg.open({ ...single(), materials: [] })).toThrow();
    expect(() => reg.open(initOf([A, A]))).toThrow();
    expect(() => reg.open({ ...single(), onScreen: 'Z' })).toThrow();
    expect(() => reg.open(initOf(['A', 'B', 'C', 'D', 'E', 'F'].map((k) => pdfInit(k as 'A'))))).toThrow();
    expect(reg.open(initOf(['A', 'B', 'C', 'D', 'E'].map((k) => pdfInit(k as 'A')))).materials.size).toBe(5);
  });
});

describe('scopeKeys', () => {
  it('the keys in key order, whatever order the materials came in', () => {
    const reg = createScopeRegistry();
    expect(scopeKeys(reg.open(initOf([C, A, B], { onScreen: 'A' })))).toEqual(['A', 'B', 'C']);
    expect(scopeKeys(reg.open(single()))).toEqual(['A']);
  });
});

describe('the tools a scope lists', () => {
  it('get_context, get_outline and search_materials always, a reading tool for each kind of material present, in TUTOR_TOOLS order', () => {
    const reg = createScopeRegistry();
    expect(toolsOf(reg.open(single()))).toEqual(['get_context', 'get_outline', 'read_pdf_pages', 'search_materials', 'propose']);
    expect(toolsOf(reg.open(initOf([B])))).toEqual(['get_context', 'get_outline', 'read_transcript', 'search_materials', 'propose']);
    expect(toolsOf(reg.open(several()))).toEqual(['get_context', 'get_outline', 'read_pdf_pages', 'read_transcript', 'search_materials', 'propose']);
  });
});

describe('the guard', () => {
  it('a call with no turn is NO_TURN whatever it asks', () => {
    const s = createScopeRegistry().open(single());
    expect(guardToolArgs(s, 'get_context', {})).toEqual({ ok: false, code: 'NO_TURN' });
    expect(guardToolArgs(s, 'read_pdf_pages', { item: OTHER_ITEM, from: 500 })).toEqual({ ok: false, code: 'NO_TURN' });
  });

  it('refuses another item and a page outside the document, and lets this item through by its id, the end of a range included', () => {
    const s = createScopeRegistry().open(single());
    s.activeTurn = turn();
    const a = s.materials.get('A')!;
    expect(guardToolArgs(s, 'get_context', {})).toEqual({ ok: true, material: null });
    expect(guardToolArgs(s, 'read_pdf_pages', { from: 1, to: 120 })).toEqual({ ok: true, material: a });
    expect(guardToolArgs(s, 'read_pdf_pages', { item: A.itemId, from: 120 })).toEqual({ ok: true, material: a });
    expect(guardToolArgs(s, 'read_pdf_pages', { item: OTHER_ITEM, from: 1 })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
    expect(guardToolArgs(s, 'read_pdf_pages', { from: 121 })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
    expect(guardToolArgs(s, 'read_pdf_pages', { from: 0 })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
    expect(guardToolArgs(s, 'read_pdf_pages', { from: 1, to: 121 })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
    expect(guardToolArgs(s, 'read_pdf_pages', { from: 1.5 })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
  });

  describe('a scope of a document A, a recording B and a document C', () => {
    const open = (): AcpScope => {
      const s = createScopeRegistry().open(several());
      s.activeTurn = turn();
      return s;
    };

    it('no material means A; a material and its own item are the same material', () => {
      const s = open();
      expect(guardToolArgs(s, 'read_pdf_pages', { from: 1 })).toEqual({ ok: true, material: s.materials.get('A') });
      expect(guardToolArgs(s, 'read_transcript', { material: 'B', from_ms: 0 })).toEqual({ ok: true, material: s.materials.get('B') });
      expect(guardToolArgs(s, 'read_transcript', { material: 'B', item: B.itemId, from_ms: 0 })).toEqual({ ok: true, material: s.materials.get('B') });
      expect(guardToolArgs(s, 'read_transcript', { item: B.itemId, from_ms: 0 })).toEqual({ ok: true, material: s.materials.get('B') });
      expect(guardToolArgs(s, 'get_outline', { material: 'C' })).toEqual({ ok: true, material: s.materials.get('C') });
    });

    it('a material and the item of another material disagree: BAD_ARGS, and the positive control passes', () => {
      const s = open();
      expect(guardToolArgs(s, 'read_pdf_pages', { material: 'A', item: A.itemId, from: 1 }).ok).toBe(true);
      expect(guardToolArgs(s, 'read_pdf_pages', { material: 'A', item: C.itemId, from: 1 })).toMatchObject({ ok: false, code: 'BAD_ARGS' });
      expect(guardToolArgs(s, 'read_transcript', { material: 'A', item: B.itemId, from_ms: 0 })).toMatchObject({ ok: false, code: 'BAD_ARGS' });
    });

    it('a key the scope does not hold, an id outside it, or a material taken out: OUT_OF_SCOPE', () => {
      const s = open();
      expect(guardToolArgs(s, 'read_pdf_pages', { material: 'C', from: 1 }).ok).toBe(true);
      expect(guardToolArgs(s, 'read_pdf_pages', { material: 'Z', from: 1 })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
      expect(guardToolArgs(s, 'read_pdf_pages', { material: 'D', from: 1 })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
      expect(guardToolArgs(s, 'read_pdf_pages', { item: OTHER_ITEM, from: 1 })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
      // An unknown id wins over a key that does resolve: nothing outside the scope is ever named in a read.
      expect(guardToolArgs(s, 'read_pdf_pages', { material: 'A', item: OTHER_ITEM, from: 1 })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
      const without = createScopeRegistry().open(initOf([A, C], { onScreen: 'A' }));
      without.activeTurn = turn();
      expect(guardToolArgs(without, 'read_pdf_pages', { material: 'B', from: 1 })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
    });

    it('propose: the material its token or arguments name, of either kind, A when none; no page or time is judged here (the place check does that)', () => {
      const s = open();
      expect(guardToolArgs(s, 'propose', {})).toEqual({ ok: true, material: s.materials.get('A') });
      expect(guardToolArgs(s, 'propose', { material: 'B' })).toEqual({ ok: true, material: s.materials.get('B') });
      expect(guardToolArgs(s, 'propose', { material: 'C', item: C.itemId })).toEqual({ ok: true, material: s.materials.get('C') });
      expect(guardToolArgs(s, 'propose', { item: B.itemId })).toEqual({ ok: true, material: s.materials.get('B') });
      expect(guardToolArgs(s, 'propose', { material: 'Z' })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
      expect(guardToolArgs(s, 'propose', { item: OTHER_ITEM })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
      expect(guardToolArgs(s, 'propose', { material: 'B', item: C.itemId })).toMatchObject({ ok: false, code: 'BAD_ARGS' });
      s.activeTurn = null;
      expect(guardToolArgs(s, 'propose', {})).toEqual({ ok: false, code: 'NO_TURN' });
    });

    it('get_context names no material: a key it is given is not looked up', () => {
      const s = open();
      expect(guardToolArgs(s, 'get_context', {})).toEqual({ ok: true, material: null });
      expect(guardToolArgs(s, 'get_context', { material: 'Z' })).toEqual({ ok: true, material: null });
    });

    it('a tool of the other kind of material is out of scope with the kind told, each way, and the same arguments on the right kind pass', () => {
      const s = open();
      expect(guardToolArgs(s, 'read_pdf_pages', { material: 'B', from: 1 })).toEqual({ ok: false, code: 'OUT_OF_SCOPE', text: 'Material B is a recording: read it with read_transcript.' });
      expect(guardToolArgs(s, 'read_transcript', { material: 'A', from_ms: 0 })).toEqual({ ok: false, code: 'OUT_OF_SCOPE', text: 'Material A is a document: read it with read_pdf_pages.' });
      expect(guardToolArgs(s, 'read_pdf_pages', { material: 'C', from: 1 }).ok).toBe(true);
      expect(guardToolArgs(s, 'read_transcript', { material: 'B', from_ms: 0 }).ok).toBe(true);
      // The outline is read of either kind.
      expect(guardToolArgs(s, 'get_outline', { material: 'B' }).ok).toBe(true);
      expect(guardToolArgs(s, 'get_outline', { material: 'A' }).ok).toBe(true);
    });

    it('a page past the material\'s own page count, not another\'s', () => {
      const s = open();
      expect(guardToolArgs(s, 'read_pdf_pages', { material: 'C', from: 12 }).ok).toBe(true);
      expect(guardToolArgs(s, 'read_pdf_pages', { material: 'C', from: 13 })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
      expect(guardToolArgs(s, 'read_pdf_pages', { material: 'A', from: 13 }).ok).toBe(true);
    });

    it('a start inside the recording: the length when it is known; with no length known, any start passes', () => {
      const s = open();
      expect(guardToolArgs(s, 'read_transcript', { material: 'B', from_ms: 3_129_999 }).ok).toBe(true);
      expect(guardToolArgs(s, 'read_transcript', { material: 'B', from_ms: 3_130_000 })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
      expect(guardToolArgs(s, 'read_transcript', { material: 'B', from_ms: 3_130_001 })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
      const unknown = createScopeRegistry().open(initOf([A, timeInit('B', { durationMs: null })]));
      unknown.activeTurn = turn();
      expect(guardToolArgs(unknown, 'read_transcript', { material: 'B', from_ms: 3_129_999 }).ok).toBe(true);
      expect(guardToolArgs(unknown, 'read_transcript', { material: 'B', from_ms: 86_399_999 }).ok).toBe(true);
    });

    it('a tool the scope does not list is out of scope', () => {
      const onlyPdf = createScopeRegistry().open(single());
      onlyPdf.activeTurn = turn();
      expect(guardToolArgs(onlyPdf, 'read_transcript', { from_ms: 0 })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
    });

    it('a search names no material unless it says so, A being no default: with none it passes though A is gone; a key it names must be held', () => {
      const s = open();
      expect(guardToolArgs(s, 'search_materials', {})).toEqual({ ok: true, material: null });
      expect(guardToolArgs(s, 'search_materials', { material: 'B' })).toMatchObject({ ok: true, material: { key: 'B' } });
      expect(guardToolArgs(s, 'search_materials', { material: 'Z' })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
      s.materials.delete('A');
      expect(guardToolArgs(s, 'search_materials', {})).toEqual({ ok: true, material: null });
      expect(guardToolArgs(s, 'read_pdf_pages', { from: 1 })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' }); // positive control: the others still need a held A
      s.activeTurn = null;
      expect(guardToolArgs(s, 'search_materials', {})).toEqual({ ok: false, code: 'NO_TURN' });
    });
  });

  it('a recording alone: a read must start inside it (the guard holds the start only)', () => {
    const s = createScopeRegistry().open(initOf([timeInit('A', { durationMs: 3_130_000 })]));
    expect(guardToolArgs(s, 'read_transcript', { from_ms: 0 })).toEqual({ ok: false, code: 'NO_TURN' });
    s.activeTurn = turn();
    expect(guardToolArgs(s, 'read_transcript', { from_ms: 3_129_999 }).ok).toBe(true);
    expect(guardToolArgs(s, 'read_transcript', { from_ms: 3_130_000 })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
    expect(guardToolArgs(s, 'read_transcript', { item: OTHER_ITEM, from_ms: 0 })).toMatchObject({ ok: false, code: 'OUT_OF_SCOPE' });
    expect(guardToolArgs(s, 'read_pdf_pages', { from: 1 })).toEqual({ ok: false, code: 'OUT_OF_SCOPE', text: 'Material A is a recording: read it with read_transcript.' });
  });
});
