import { randomBytes, timingSafeEqual } from 'node:crypto';
import { MATERIAL_KEYS, TUTOR_LIMITS, TUTOR_TOOLS, type MaterialKey, type PassageKind, type PDF_CHUNKER, type TimeMedia, type TutorTool } from '@learn/domain';
import { newNonce } from './boundary';

/** The outline as the reader resolved it when the question was sent: its first entries, and whether every page is known. */
export interface OutlineSnapshot { entries: Array<{ title: string; depth: number; pageIndex: number | null }>; complete: boolean; total: number }
/** A passage of the question being answered, as get_context tells it (spec 6.4): its number, its material and where it lies. */
export interface TurnPassage {
  n: number; key: MaterialKey; kind: PassageKind; pageIndex: number | null; startMs: number | null; endMs: number | null;
  /** Whether the picture went to the agent (a region or a frame); one that takes no images was only told of it. null: no picture. */
  image: 'sent' | 'unsent' | null;
}
/** The question being answered: the answer's message, the passages it carried, the new pages and cues its tools returned and the searches it made. */
export interface ActiveTurn { tutorMessageId: string; passages: readonly TurnPassage[]; pagesReturned: number; cuesReturned: number; searches: number }

/** The reader's numbers for a document: pdf.js's page count, the outline it resolved (null: not known yet) and the 0-based page it showed (null off screen). */
export interface PdfMaterial {
  kind: 'pdf'; pageCount: number; outline: OutlineSnapshot | null; readerPage: number | null;
  /** Whether the file's paragraphs were ready when the scope opened or the last read found them so. */
  paragraphs: boolean;
  /** The 0-based pages this ACP session returned, with the paragraph marks they went with (null: whole). */
  readonly returnedPages: Map<number, typeof PDF_CHUNKER | null>;
}
/** A recording's numbers: how long it is (null: not known), where the reader is (null off screen) and the track showing (null: no subtitles). */
export interface TimeMaterial {
  kind: 'time'; media: TimeMedia; durationMs: number | null; readerMs: number | null;
  track: { assetId: string; sha256: string; language: string | null; cues: number } | null;
  /** `${trackSha}:${cueIndex}` of every cue this ACP session returned with its text. */
  readonly returnedCues: Set<string>;
}
export interface ScopeMaterial { key: MaterialKey; itemId: string; revisionId: string; sha256: string; title: string; material: PdfMaterial | TimeMaterial }
export type ScopeMaterialInit = Omit<ScopeMaterial, 'material'> & { material: Omit<PdfMaterial, 'returnedPages'> | Omit<TimeMaterial, 'returnedCues'> };

/** What one ACP session may read, held in main's memory only: gone with the session, never kept across a restart. */
export interface AcpScope {
  readonly token: string;
  readonly nonce: string;
  readonly conversationId: string;
  /** The session's active materials by key; the numbers of the one on screen are the reader's, the others' are what main knows. */
  readonly materials: Map<MaterialKey, ScopeMaterial>;
  /** The material the tab showed when the question was asked. */
  onScreen: MaterialKey;
  activeTurn: ActiveTurn | null;
  /** Whether the token is bound to the MCP session it opened (the transport sets it at initialize); off for an agent whose catalog says so. */
  readonly bindMcpSession: boolean;
  mcpSessionId: string | null;
}

export interface ScopeRegistry {
  open(init: { conversationId: string; materials: readonly ScopeMaterialInit[]; onScreen: MaterialKey; bindMcpSession: boolean }): AcpScope;
  find(token: string): AcpScope | null;
  close(token: string): void;
  size(): number;
}

/** A material as a scope holds it: the numbers it opened with and nothing returned yet. */
export const scopeMaterialOf = (m: ScopeMaterialInit): ScopeMaterial => ({
  ...m, material: m.material.kind === 'pdf' ? { ...m.material, returnedPages: new Map() } : { ...m.material, returnedCues: new Set() },
});

const TOKEN_BYTES = 32;

/** `nonce` is a seam for E2E, which fixes it to look for it in a prompt; the app always draws a random one. */
export function createScopeRegistry(opts: { nonce?: () => string } = {}): ScopeRegistry {
  const nonce = opts.nonce ?? newNonce;
  const scopes = new Map<string, AcpScope>();
  return {
    open(init) {
      const materials = new Map<MaterialKey, ScopeMaterial>();
      for (const m of init.materials) {
        if (materials.has(m.key)) throw new Error('a scope holds each key once');
        materials.set(m.key, scopeMaterialOf(m));
      }
      if (materials.size < 1 || materials.size > TUTOR_LIMITS.materialsPerSession) throw new Error('a scope holds one to five materials');
      if (!materials.has(init.onScreen)) throw new Error('the material on screen is one of the scope');
      const scope: AcpScope = {
        token: randomBytes(TOKEN_BYTES).toString('hex'), nonce: nonce(), conversationId: init.conversationId, materials, onScreen: init.onScreen,
        activeTurn: null, bindMcpSession: init.bindMcpSession, mcpSessionId: null,
      };
      scopes.set(scope.token, scope);
      return scope;
    },
    find(token) {
      const given = Buffer.from(String(token), 'utf8');
      // A token's length is no secret; its bytes are compared with every live token, without stopping at a match.
      if (given.length !== TOKEN_BYTES * 2) return null;
      let hit: AcpScope | null = null;
      for (const [known, scope] of scopes) {
        if (timingSafeEqual(given, Buffer.from(known, 'utf8'))) hit = scope;
      }
      return hit;
    },
    close(token) {
      const scope = scopes.get(token);
      // A tool call still running for this session finds its question over and keeps nothing.
      if (scope) scope.activeTurn = null;
      scopes.delete(token);
    },
    size: () => scopes.size,
  };
}

/** The scope's keys in key order. */
export function scopeKeys(scope: Pick<AcpScope, 'materials'>): MaterialKey[] {
  return MATERIAL_KEYS.filter((k) => scope.materials.has(k));
}

/**
 * The tools a scope lists, in TUTOR_TOOLS order: get_context, get_outline, search_materials and propose always, read_pdf_pages with a document,
 * read_transcript with a recording. A tool the agent is not told of is one the model never calls, so the list follows the kinds of material present.
 */
export function toolsOf(scope: Pick<AcpScope, 'materials'>): TutorTool[] {
  const kinds = new Set([...scope.materials.values()].map((m) => m.material.kind));
  return TUTOR_TOOLS.filter((t) => t === 'get_context' || t === 'get_outline' || t === 'search_materials' || t === 'propose'
    || (t === 'read_pdf_pages' && kinds.has('pdf')) || (t === 'read_transcript' && kinds.has('time')));
}

export type Guard = { ok: true; material: ScopeMaterial | null } | { ok: false; code: 'OUT_OF_SCOPE' | 'NO_TURN' | 'BAD_ARGS'; text?: string };

const inDocument = (n: number | undefined, pageCount: number): boolean => n === undefined || (Number.isInteger(n) && n >= 1 && n <= pageCount);
const outOfScope = (text?: string): Guard => (text === undefined ? { ok: false, code: 'OUT_OF_SCOPE' } : { ok: false, code: 'OUT_OF_SCOPE', text });

/** The material a call names, when it names one the scope holds and its key and item agree: key, item id or neither (A). */
export function materialOfArgs(scope: Pick<AcpScope, 'materials'>, args: { material?: string; item?: string }): ScopeMaterial | null {
  const byItem = args.item === undefined ? undefined : [...scope.materials.values()].find((m) => m.itemId === args.item);
  const byKey = args.material === undefined ? undefined : scope.materials.get(args.material as MaterialKey);
  if ((args.item !== undefined && byItem === undefined) || (args.material !== undefined && byKey === undefined)) return null;
  if (byItem !== undefined && byKey !== undefined && byItem !== byKey) return null;
  return byKey ?? byItem ?? scope.materials.get('A') ?? null;
}

/**
 * What a tool call asks for, in this order: a question to answer; a material the session holds (named by key, by item id, or A when
 * neither is given; both must name the same one); a tool its kind is read with; the pages of the document or a start inside the recording.
 */
export function guardToolArgs(scope: AcpScope, tool: TutorTool, args: { material?: string; item?: string; from?: number; to?: number; from_ms?: number }): Guard {
  // Checked first: with no answer to put it on, even a refusal cannot be recorded.
  if (scope.activeTurn === null) return { ok: false, code: 'NO_TURN' };
  // A tool of the reading kinds is judged by the material it names, which tells the agent what to read it with; the rest are listed or refused.
  if (tool !== 'read_pdf_pages' && tool !== 'read_transcript' && !toolsOf(scope).includes(tool)) return outOfScope();
  if (tool === 'get_context') return { ok: true, material: null };
  // A search with no key reads every material the scope holds, so it needs none of them, A least of all.
  if (tool === 'search_materials' && args.material === undefined) return { ok: true, material: null };

  const found = materialOfArgs(scope, args);
  if (found === null) {
    // Both given and both held, but of two materials: that is a malformed call, not a material outside the scope.
    const byItem = args.item === undefined ? undefined : [...scope.materials.values()].find((m) => m.itemId === args.item);
    const byKey = args.material === undefined ? undefined : scope.materials.get(args.material as MaterialKey);
    return byItem !== undefined && byKey !== undefined ? { ok: false, code: 'BAD_ARGS' } : outOfScope();
  }
  const m = found.material;

  // A proposal's place is a cite token, checked against what this answer read (propose.ts); here only its material is.
  if (tool === 'get_outline' || tool === 'propose') return { ok: true, material: found };
  if (tool === 'read_pdf_pages' && m.kind !== 'pdf') return outOfScope(`Material ${found.key} is a recording: read it with read_transcript.`);
  if (tool === 'read_transcript' && m.kind !== 'time') return outOfScope(`Material ${found.key} is a document: read it with read_pdf_pages.`);
  if (m.kind === 'pdf') {
    if (!inDocument(args.from, m.pageCount) || !inDocument(args.to, m.pageCount)) return outOfScope();
    return { ok: true, material: found };
  }
  // to_ms only cuts the window, so a start inside the recording is all that is asked of it; with no length known there is nothing to hold it to.
  if (args.from_ms !== undefined && !(Number.isFinite(args.from_ms) && args.from_ms >= 0 && (m.durationMs === null || args.from_ms < m.durationMs))) return outOfScope();
  return { ok: true, material: found };
}
