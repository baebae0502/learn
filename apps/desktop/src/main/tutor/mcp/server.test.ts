import { afterEach, beforeEach, describe, expect, it, vi, type Mock, type MockInstance } from 'vitest';
import { newId, tutorEnvelope, type TutorEnvelope, type TutorTool } from '@learn/domain';
import { createScopeRegistry, type AcpScope, type OutlineSnapshot } from '../scope';
import { initOf, pdfInit, timeInit } from '../scope-kit';
import { TOOL_ANNOTATIONS, TOOL_DESCRIPTIONS, callTool, toolDescription, type ToolCallResult, type ToolDeps } from '../tools';
import { MCP_VERSIONS, createMcpServer, toolDefinitions, type McpConnection } from './server';

const ITEM = newId();
const ITEM_B = newId();
const REVISION = newId();
const OUTLINE: OutlineSnapshot = { entries: [{ title: 'Introduction', depth: 0, pageIndex: 0 }], complete: true, total: 1 };
const turn = (): NonNullable<AcpScope['activeTurn']> => ({ tutorMessageId: newId(), passages: [], pagesReturned: 0, cuesReturned: 0, searches: 0 });

function scopeOf(withTurn = true): AcpScope {
  const s = createScopeRegistry().open(initOf([pdfInit('A', { itemId: ITEM, revisionId: REVISION, sha256: 'a'.repeat(64), title: 'Paper', pageCount: 12, outline: OUTLINE, readerPage: 0 })]));
  if (withTurn) s.activeTurn = turn();
  return s;
}
const TRACK_SHA = 'b'.repeat(64);
const CUES = [
  { index: 0, startMs: 1_080_000, endMs: 1_082_000, text: 'first line' },
  { index: 1, startMs: 1_082_000, endMs: 1_084_000, text: 'second line' },
];
function timeScopeOf(): AcpScope {
  const s = createScopeRegistry().open(initOf([timeInit('A', {
    itemId: ITEM, revisionId: REVISION, sha256: 'a'.repeat(64), title: 'Lecture', media: 'audio', durationMs: 3_130_000, readerMs: 1_080_000, track: { assetId: newId(), sha256: TRACK_SHA, language: 'ko', cues: 2 },
  })]));
  s.activeTurn = turn();
  return s;
}
/** A document A on screen and a recording B beside it. */
function mixedScopeOf(): AcpScope {
  const s = createScopeRegistry().open(initOf([
    pdfInit('A', { itemId: ITEM, revisionId: REVISION, sha256: 'a'.repeat(64), title: 'Paper', pageCount: 12, outline: OUTLINE, readerPage: 0 }),
    timeInit('B', { itemId: ITEM_B, sha256: 'c'.repeat(64), title: 'Lecture', media: 'audio', durationMs: 3_130_000, readerMs: null, track: { assetId: newId(), sha256: TRACK_SHA, language: 'ko', cues: 2 } }),
  ]));
  s.activeTurn = turn();
  return s;
}

// get_context and get_outline never read page text: a read would be a bug in what these tests send.
const deps: ToolDeps = {
  text: {
    pages: () => { throw new Error('no page text in these tests'); },
    stateOf: () => { throw new Error('no page text in these tests'); },
    paragraphs: () => [],
    paragraphsFailed: () => false,
    paragraphsReady: () => true,
    docFacts: () => null,
  },
  // The one track of these tests holds 'first line' and 'second line'; a document has no match.
  search: {
    bodyHits: () => ({ hits: [], total: 0 }),
    cueHits: (sha, words) => {
      const rows = sha === TRACK_SHA ? CUES.filter((c) => words.fts.every((w) => c.text.includes(w))) : [];
      return { hits: rows.map((c) => ({ cueIndex: c.index, startMs: c.startMs, endMs: c.endMs, at: 0, text: c.text })), total: rows.length };
    },
    stateOf: () => ({ state: 'done', pages: 12, truncated: false }),
  },
  cues: {
    cueRun: (sha, from, end) => (sha === TRACK_SHA ? CUES.filter((c) => c.endMs > from && c.startMs < end) : []),
    cuesAt: () => [],
  },
  prioritize: () => {},
  delay: async () => {},
  now: () => 0,
};

let scope: AcpScope;
let call: Mock<(s: AcpScope, name: TutorTool, args: unknown) => Promise<ToolCallResult>>;
let server: ReturnType<typeof createMcpServer>;
let info: MockInstance<typeof console.info>;
beforeEach(() => {
  info = vi.spyOn(console, 'info').mockImplementation(() => {});
  scope = scopeOf();
  call = vi.fn((s: AcpScope, name: TutorTool, args: unknown) => callTool(s, name, args, deps));
  server = createMcpServer({ call: (s, name, args) => call(s, name, args) });
});
afterEach(() => vi.restoreAllMocks());

const conn = (): McpConnection => ({ version: null });
/** A connection that negotiated `v`. */
async function opened(v: string): Promise<McpConnection> {
  const c = conn();
  await server.handle(scope, c, { jsonrpc: '2.0', id: 'init', method: 'initialize', params: { protocolVersion: v } });
  return c;
}
type CallReply = { id: unknown; result: { content: Array<{ type: string; text: string }>; isError: boolean; structuredContent?: TutorEnvelope } };

describe('createMcpServer', () => {
  it('negotiates the version: a known one is kept, an unknown one gets Learn\'s newest', async () => {
    const c = conn();
    expect(await server.handle(scope, c, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: { roots: {}, elicitation: {} }, clientInfo: { name: 'claude-code', version: '2.1.318' }, _meta: { y: 1 } } }))
      .toMatchObject({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'learn' } } });
    expect(c.version).toBe('2025-11-25');
    expect(await server.handle(scope, conn(), { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2099-01-01' } }))
      .toMatchObject({ result: { protocolVersion: '2025-11-25' } });
  });

  it('keeps each of its four versions, and answers initialize with exactly the strict shape', async () => {
    for (const v of MCP_VERSIONS) {
      const c = conn();
      const r = await server.handle(scope, c, { jsonrpc: '2.0', id: v, method: 'initialize', params: { protocolVersion: v, extra: true } });
      expect(r).toEqual({ jsonrpc: '2.0', id: v, result: { protocolVersion: v, capabilities: { tools: {} }, serverInfo: { name: 'learn', version: expect.any(String) } } });
      expect(c.version).toBe(v);
    }
    const versioned = createMcpServer({ call: (s, name, args) => call(s, name, args), version: '1.2.3' });
    expect(await versioned.handle(scope, conn(), { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }))
      .toMatchObject({ result: { serverInfo: { name: 'learn', version: '1.2.3' } } });
  });

  it('answers no notification, and -32601 to server/discover and any other request', async () => {
    expect(await server.handle(scope, conn(), { jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 3 } })).toBeNull();
    expect(await server.handle(scope, conn(), { jsonrpc: '2.0', id: 4, method: 'server/discover' })).toMatchObject({ error: { code: -32601 } });
    expect(await server.handle(scope, conn(), { jsonrpc: '2.0', id: 5, method: 'resources/list' })).toMatchObject({ error: { code: -32601 } });
  });

  it('answers notifications/initialized and a client\'s own answer with nothing', async () => {
    const c = await opened('2025-11-25');
    expect(await server.handle(scope, c, { jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
    expect(await server.handle(scope, c, { jsonrpc: '2.0', id: 9, result: {} })).toBeNull();
    expect(await server.handle(scope, c, { jsonrpc: '2.0', id: 10, error: { code: -1, message: 'no' } })).toBeNull();
    expect(c.version).toBe('2025-11-25');
  });

  type Listed = { result: { tools: Array<{ name: string; description: string; inputSchema: { additionalProperties?: boolean }; annotations: Record<string, boolean> }> } };
  const listed = async (of: AcpScope): Promise<Listed> => (await server.handle(of, await opened('2025-11-25'), { jsonrpc: '2.0', id: 6, method: 'tools/list' })) as Listed;
  const readOnly = (r: Listed): boolean[] => r.result.tools.map((t) => t.annotations.readOnlyHint!);

  it('lists the four read-only tools of a document and propose with strict input schemas, each taking a material key (a renamed tool or field breaks this)', async () => {
    const r = await listed(scope);
    expect(r.result.tools.map((t) => t.name)).toEqual(['get_context', 'get_outline', 'read_pdf_pages', 'search_materials', 'propose']);
    expect(r.result.tools.every((t) => t.inputSchema.additionalProperties === false)).toBe(true);
    expect(readOnly(r)).toEqual([true, true, true, true, false]);
    expect(r.result.tools.at(-1)!.annotations).toEqual({ readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });
    expect(JSON.stringify(r.result.tools)).toContain('"material"');
    expect(r.result.tools).toMatchSnapshot();
  });

  it('lists the four tools of a recording, one of them read_transcript, and propose, its own snapshot', async () => {
    const time = timeScopeOf();
    const r = await listed(time);
    expect(r.result.tools.map((t) => t.name)).toEqual(['get_context', 'get_outline', 'read_transcript', 'search_materials', 'propose']);
    expect(r.result.tools.map((t) => t.description)).toEqual([
      TOOL_DESCRIPTIONS.get_context, 'A recording has no table of contents: this returns an empty list.', toolDescription('read_transcript', time), TOOL_DESCRIPTIONS.search_materials, TOOL_DESCRIPTIONS.propose,
    ]);
    expect(r.result.tools.every((t) => t.inputSchema.additionalProperties === false)).toBe(true);
    expect(readOnly(r)).toEqual([true, true, true, true, false]);
    expect(r.result.tools).toMatchSnapshot();
    // The other material's reading tool is not listed (the search's own text, fixed by the spec, names both).
    expect(r.result.tools.map((t) => t.name)).not.toContain('read_pdf_pages');
  });

  it('lists all six tools of a document with a recording, in TUTOR_TOOLS order, the reading ones told to name the material', async () => {
    const mixed = mixedScopeOf();
    const r = await listed(mixed);
    expect(r.result.tools.map((t) => t.name)).toEqual(['get_context', 'get_outline', 'read_pdf_pages', 'read_transcript', 'search_materials', 'propose']);
    expect(r.result.tools.map((t) => t.description)).toEqual([
      TOOL_DESCRIPTIONS.get_context, toolDescription('get_outline', mixed), toolDescription('read_pdf_pages', mixed), toolDescription('read_transcript', mixed), TOOL_DESCRIPTIONS.search_materials,
      TOOL_DESCRIPTIONS.propose,
    ]);
    expect(readOnly(r)).toEqual([true, true, true, true, true, false]);
    expect(r.result.tools[2]!.description).toContain('Name the material by its key with material');
    expect(r.result.tools).toMatchSnapshot();
  });

  it('takes all four tools by name on tools/call, and leaves the kind of material to the scope\'s guard', async () => {
    const time = timeScopeOf();
    const c = await opened('2025-11-25');
    const ok = (await server.handle(time, c, { jsonrpc: '2.0', id: 20, method: 'tools/call', params: { name: 'read_transcript', arguments: { from_ms: 1_080_000, to_ms: 1_090_000 } } })) as CallReply;
    expect(ok.result.isError).toBe(false);
    const envelope = tutorEnvelope.parse(ok.result.structuredContent);
    expect(envelope).toMatchObject({ tool: 'read_transcript', returned: 2, total: 2, provenance: { sha256: TRACK_SHA, parser: 'subtitle-1' } });
    expect(envelope.transcript!.text).toContain('first line');
    expect(envelope.transcript!.text).toContain('second line');
    expect(envelope.transcript!.cues.map((x) => x.cite)).toEqual(['[[t18:00]]', '[[t18:02]]']);
    expect(ok.result.content[0]!.text).toMatch(/^read_transcript · /);
    // The PDF's tool on a recording's scope is the guard's refusal, not an unknown tool.
    const wrong = (await server.handle(time, c, { jsonrpc: '2.0', id: 21, method: 'tools/call', params: { name: 'read_pdf_pages', arguments: { from: 1 } } })) as CallReply;
    expect(wrong.result).toEqual({ content: [{ type: 'text', text: 'Material A is a recording: read it with read_transcript.' }], isError: true });
  });

  it('reads the pages of the material a mixed scope\'s call names, and refuses the same call at the one it does not', async () => {
    const mixed = mixedScopeOf();
    const c = await opened('2025-11-25');
    let nowRead = 0;
    const withText: ToolDeps = {
      ...deps,
      text: { ...deps.text, pages: () => [{ pageIndex: 0, text: 'zebra page' }], stateOf: () => ({ state: 'done', pages: 12, truncated: false }), paragraphs: () => [], paragraphsReady: () => true },
      now: () => (nowRead += 1),
    };
    const own = createMcpServer({ call: (s, name, args) => callTool(s, name, args, withText) });
    const ok = (await own.handle(mixed, c, { jsonrpc: '2.0', id: 30, method: 'tools/call', params: { name: 'read_pdf_pages', arguments: { material: 'A', from: 1 } } })) as CallReply;
    expect(ok.result.isError).toBe(false);
    expect(tutorEnvelope.parse(ok.result.structuredContent)).toMatchObject({ tool: 'read_pdf_pages', item: { id: ITEM, key: 'A' }, pages: [{ cite: '[[A:p1]]' }] });
    const b = (await own.handle(mixed, c, { jsonrpc: '2.0', id: 31, method: 'tools/call', params: { name: 'read_transcript', arguments: { material: 'B', from_ms: 1_080_000, to_ms: 1_090_000 } } })) as CallReply;
    expect(b.result.isError).toBe(false);
    expect(tutorEnvelope.parse(b.result.structuredContent)).toMatchObject({ tool: 'read_transcript', item: { id: ITEM_B, key: 'B' }, returned: 2 });
    const wrong = (await own.handle(mixed, c, { jsonrpc: '2.0', id: 32, method: 'tools/call', params: { name: 'read_pdf_pages', arguments: { material: 'B', from: 1 } } })) as CallReply;
    expect(wrong.result).toEqual({ content: [{ type: 'text', text: 'Material B is a recording: read it with read_transcript.' }], isError: true });
  });

  it('a search over MCP answers with places and an envelope that has no item; a bad query is an error result, not a protocol error', async () => {
    const c = await opened('2025-11-25');
    const time = timeScopeOf();
    const ok = (await server.handle(time, c, { jsonrpc: '2.0', id: 33, method: 'tools/call', params: { name: 'search_materials', arguments: { query: 'second', extra: 1 } } })) as CallReply;
    expect(ok.result.isError).toBe(false);
    const envelope = tutorEnvelope.parse(ok.result.structuredContent);
    expect(envelope).toMatchObject({ tool: 'search_materials', returned: 1, total: 1, provenance: { parser: 'search-1' }, hits: [{ key: 'A', label: '18:02', cite: '[[t18:02]]' }] });
    expect(envelope.item).toBeUndefined();
    expect(ok.result.content[0]!.text).toMatch(/^search_materials · "second" · searched 1 material · returned 1 place/);
    const none = (await server.handle(time, c, { jsonrpc: '2.0', id: 34, method: 'tools/call', params: { name: 'search_materials', arguments: { query: 'x' } } })) as CallReply;
    expect(none.result).toEqual({ content: [{ type: 'text', text: 'Search needs a word of two or more letters.' }], isError: true });
  });

  it('builds the tool definitions from the strict zod shapes, with spec 5.1\'s descriptions and each tool\'s own four hints', () => {
    const defs = toolDefinitions(scope);
    expect(toolDefinitions(timeScopeOf()).map((t) => t.name)).toEqual(['get_context', 'get_outline', 'read_transcript', 'search_materials', 'propose']);
    expect(defs.map((t) => t.name)).toEqual(['get_context', 'get_outline', 'read_pdf_pages', 'search_materials', 'propose']);
    expect(defs.map((t) => t.description)).toEqual([TOOL_DESCRIPTIONS.get_context, TOOL_DESCRIPTIONS.get_outline, TOOL_DESCRIPTIONS.read_pdf_pages, TOOL_DESCRIPTIONS.search_materials, TOOL_DESCRIPTIONS.propose]);
    for (const t of defs) {
      expect(t.annotations).toEqual(TOOL_ANNOTATIONS[t.name]);
      expect(t.inputSchema).toMatchObject({ type: 'object', additionalProperties: false });
      // The dialect is MCP's default, so it is not named; a 2024-11-05 client reads the same keywords.
      expect(t.inputSchema).not.toHaveProperty('$schema');
    }
    expect(defs[2]!.inputSchema).toMatchObject({
      required: ['from'], properties: { from: { type: 'integer', minimum: 1 }, to: { type: 'integer' }, item: { format: 'uuid' }, material: { type: 'string', pattern: '^[A-Z]$' } },
    });
  });

  it('a list in which a reading tool is not read-only, or propose says it is, is never sent: -32603, its code alone in the log', async () => {
    const hints = TOOL_ANNOTATIONS as unknown as Record<string, { readOnlyHint: boolean }>;
    const c = await opened('2025-11-25');
    for (const [tool, wrong] of [['get_outline', false], ['propose', true]] as const) {
      hints[tool]!.readOnlyHint = wrong;
      try {
        expect(await server.handle(scope, c, { jsonrpc: '2.0', id: 40, method: 'tools/list' }), tool).toEqual({ jsonrpc: '2.0', id: 40, error: { code: -32603, message: 'Internal error' } });
      } finally {
        hints[tool]!.readOnlyHint = !wrong;
      }
    }
    expect(info.mock.calls).toEqual([['[tutor] mcp-call-failed code=INTERNAL'], ['[tutor] mcp-call-failed code=INTERNAL']]);
    // Positive control: the hints as they are list.
    expect(await server.handle(scope, c, { jsonrpc: '2.0', id: 41, method: 'tools/list' })).toMatchObject({ result: { tools: expect.any(Array) } });
  });

  it('answers ping with an empty result', async () => {
    expect(await server.handle(scope, conn(), { jsonrpc: '2.0', id: 'p', method: 'ping' })).toEqual({ jsonrpc: '2.0', id: 'p', result: {} });
  });

  it('carries structuredContent only on 2025-06-18 and 2025-11-25', async () => {
    const msg = { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'get_outline', arguments: {} } };
    for (const v of ['2025-11-25', '2025-06-18'] as const) {
      const r = (await server.handle(scope, await opened(v), msg)) as CallReply;
      expect(r.result.isError).toBe(false);
      expect(r.result.content).toEqual([{ type: 'text', text: expect.stringMatching(/^get_outline · /) }]);
      expect(tutorEnvelope.parse(r.result.structuredContent)).toMatchObject({ tool: 'get_outline', item: { id: ITEM }, returned: 1 });
    }
    for (const c of [await opened('2025-03-26'), await opened('2024-11-05')]) {
      const r = (await server.handle(scope, c, msg)) as CallReply;
      expect(r.result.content[0]!.text).toMatch(/^get_outline · /);
      expect(r.result).not.toHaveProperty('structuredContent');
      expect(Object.keys(r.result).sort()).toEqual(['content', 'isError']);
    }
    expect(call).toHaveBeenCalledTimes(4);
    expect(call.mock.calls[0]).toEqual([scope, 'get_outline', {}]);
  });

  it('before initialize, tools are neither listed nor called: -32600 "Server not initialized"; ping, -32601 and notifications as ever', async () => {
    const c = conn();
    const notYet = (id: number) => ({ jsonrpc: '2.0', id, error: { code: -32600, message: 'Server not initialized' } });
    expect(await server.handle(scope, c, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).toEqual(notYet(1));
    expect(await server.handle(scope, c, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_outline', arguments: {} } })).toEqual(notYet(2));
    expect(await server.handle(scope, c, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'read_file' } })).toEqual(notYet(3));
    expect(await server.handle(scope, c, { jsonrpc: '2.0', id: 4, method: 'tools/call' })).toEqual(notYet(4));
    expect(call).not.toHaveBeenCalled();
    expect(await server.handle(scope, c, { jsonrpc: '2.0', id: 5, method: 'ping' })).toEqual({ jsonrpc: '2.0', id: 5, result: {} });
    expect(await server.handle(scope, c, { jsonrpc: '2.0', id: 6, method: 'server/discover' })).toMatchObject({ error: { code: -32601 } });
    expect(await server.handle(scope, c, { jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
    expect(c.version).toBeNull();
    // A failed initialize negotiates nothing, so the tools stay closed.
    expect(await server.handle(scope, c, { jsonrpc: '2.0', id: 7, method: 'initialize', params: {} })).toMatchObject({ error: { code: -32602 } });
    expect(await server.handle(scope, c, { jsonrpc: '2.0', id: 8, method: 'tools/list' })).toEqual(notYet(8));
    // Positive control: the same connection, initialized, lists and calls.
    await server.handle(scope, c, { jsonrpc: '2.0', id: 9, method: 'initialize', params: { protocolVersion: '2025-11-25' } });
    expect(await server.handle(scope, c, { jsonrpc: '2.0', id: 10, method: 'tools/list' })).toMatchObject({ result: { tools: expect.any(Array) } });
    expect(await server.handle(scope, c, { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'get_outline' } })).toMatchObject({ result: { isError: false } });
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('a tool that is not Learn\'s is -32602 "Unknown tool", and the tools are never called', async () => {
    for (const name of ['read_file', 'Bash', 'toString', '__proto__', 'mcp__learn__get_context']) {
      expect(await server.handle(scope, await opened('2025-11-25'), { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name, arguments: {} } }))
        .toEqual({ jsonrpc: '2.0', id: 8, error: { code: -32602, message: 'Unknown tool' } });
    }
    expect(call).not.toHaveBeenCalled();
  });

  it('a call outside the scope is the tools\' refusal, isError true, with no envelope', async () => {
    const r = (await server.handle(scope, await opened('2025-11-25'), { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'get_outline', arguments: { item: newId() } } })) as CallReply;
    expect(r.result).toEqual({ content: [{ type: 'text', text: 'This material is outside this conversation.' }], isError: true });
    const idle = scopeOf(false);
    const off = (await server.handle(idle, await opened('2025-11-25'), { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'get_context' } })) as CallReply;
    expect(off.result).toEqual({ content: [{ type: 'text', text: 'This material is outside this conversation.' }], isError: true });
  });

  it('reads loosely: unknown fields and _meta are dropped, a missing arguments is no arguments', async () => {
    const r = (await server.handle(scope, await opened('2025-11-25'), {
      jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'get_context', _meta: { progressToken: 1 }, extra: 'x' }, extra: 'y',
    })) as CallReply;
    expect(r.result.isError).toBe(false);
    expect(call).toHaveBeenCalledWith(scope, 'get_context', undefined);
  });

  it('a request whose fields Learn reads have the wrong type is -32602; a message that is not JSON-RPC is -32600 with no id', async () => {
    const c = await opened('2025-11-25');
    expect(await server.handle(scope, conn(), { jsonrpc: '2.0', id: 12, method: 'initialize', params: {} })).toMatchObject({ id: 12, error: { code: -32602 } });
    expect(await server.handle(scope, conn(), { jsonrpc: '2.0', id: 13, method: 'initialize', params: { protocolVersion: 20251125 } })).toMatchObject({ id: 13, error: { code: -32602 } });
    expect(await server.handle(scope, c, { jsonrpc: '2.0', id: 14, method: 'tools/call', params: { name: 3 } })).toMatchObject({ id: 14, error: { code: -32602 } });
    expect(await server.handle(scope, c, { jsonrpc: '2.0', id: 15, method: 'tools/call' })).toMatchObject({ id: 15, error: { code: -32602 } });
    expect(call).not.toHaveBeenCalled();
    for (const bad of [null, 'x', [], [{ jsonrpc: '2.0', id: 1, method: 'ping' }], { jsonrpc: '1.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', id: null, method: 'ping' }, { jsonrpc: '2.0', id: {}, method: 'ping' }, { jsonrpc: '2.0' }]) {
      expect(await server.handle(scope, c, bad)).toEqual({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } });
    }
    expect(c.version).toBe('2025-11-25');
  });

  it('a failed call is -32603 with its code alone in the log; a result that breaks the strict shape is never sent', async () => {
    const failing = createMcpServer({ call: async () => { throw new Error('page text of the secret paper'); } });
    expect(await failing.handle(scope, await opened('2025-11-25'), { jsonrpc: '2.0', id: 16, method: 'tools/call', params: { name: 'get_context' } }))
      .toEqual({ jsonrpc: '2.0', id: 16, error: { code: -32603, message: 'Internal error' } });
    const loose = { tool: 'get_context', item: { id: ITEM, title: 't', key: 'A' }, returned: 0, total: 0, limited: false, next: null, provenance: { revisionId: REVISION, sha256: 'a'.repeat(64), parser: 'pdf-text-2' }, secret: 'x' };
    const malformed = createMcpServer({ call: async () => ({ isError: false, text: 'x', envelope: loose as unknown as TutorEnvelope, read: null }) });
    expect(await malformed.handle(scope, await opened('2025-11-25'), { jsonrpc: '2.0', id: 17, method: 'tools/call', params: { name: 'get_context' } }))
      .toEqual({ jsonrpc: '2.0', id: 17, error: { code: -32603, message: 'Internal error' } });
    expect(info.mock.calls).toEqual([['[tutor] mcp-call-failed code=INTERNAL'], ['[tutor] mcp-call-failed code=INTERNAL']]);
  });
});
