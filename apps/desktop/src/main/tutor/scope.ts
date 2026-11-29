import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { PdfSpanAnchor, TimeMedia, TutorTool } from '@learn/domain';
import { newNonce } from './boundary';

/** The outline as the reader resolved it when the question was sent: its first entries, and whether every page is known. */
export interface OutlineSnapshot { entries: Array<{ title: string; depth: number; pageIndex: number | null }>; complete: boolean; total: number }
export interface TurnSelection { anchor: PdfSpanAnchor; text: string }
/** The question being answered: the answer's message, the passage it carried, the new pages and cues its tools returned and the frame it carried. */
export interface ActiveTurn {
  tutorMessageId: string; selection: TurnSelection | null; pagesReturned: number; cuesReturned: number; /** sent: whether the picture went to the agent; one that takes no images was only told of it. */
  frame: { atMs: number; sent: boolean } | null;
}

/** The reader's numbers for the question being answered: pdf.js's page count, the outline it resolved, and the 0-based page it showed. */
export interface PdfMaterial {
  kind: 'pdf'; pageCount: number; outline: OutlineSnapshot; readerPage: number;
  /** The 0-based pages this ACP session's tools returned with their text. */
  readonly returnedPages: Set<number>;
}
/** The recording's numbers: how long it is, where the reader is and the track showing (null: no subtitles). */
export interface TimeMaterial {
  kind: 'time'; media: TimeMedia; durationMs: number; readerMs: number;
  track: { assetId: string; sha256: string; language: string | null; cues: number } | null;
  /** `${trackSha}:${cueIndex}` of every cue this ACP session returned with its text. */
  readonly returnedCues: Set<string>;
}
export type Material = PdfMaterial | TimeMaterial;
export type MaterialInit = Omit<PdfMaterial, 'returnedPages'> | Omit<TimeMaterial, 'returnedCues'>;

/** What one ACP session may read, held in main's memory only: gone with the session, never kept across a restart. */
export interface AcpScope {
  readonly token: string;
  readonly nonce: string;
  readonly conversationId: string;
  readonly itemId: string;
  readonly revisionId: string;
  readonly sha256: string;
  readonly title: string;
  /** Fixed for the ACP session: one conversation reads one material. */
  material: Material;
  activeTurn: ActiveTurn | null;
  /** Whether the token is bound to the MCP session it opened (the transport sets it at initialize); off for an agent whose catalog says so. */
  readonly bindMcpSession: boolean;
  mcpSessionId: string | null;
}

export interface ScopeRegistry {
  open(init: Omit<AcpScope, 'token' | 'nonce' | 'activeTurn' | 'mcpSessionId' | 'material'> & { material: MaterialInit }): AcpScope;
  find(token: string): AcpScope | null;
  close(token: string): void;
  size(): number;
}

const TOKEN_BYTES = 32;

/** `nonce` is a seam for E2E, which fixes it to look for it in a prompt; the app always draws a random one. */
export function createScopeRegistry(opts: { nonce?: () => string } = {}): ScopeRegistry {
  const nonce = opts.nonce ?? newNonce;
  const scopes = new Map<string, AcpScope>();
  return {
    open(init) {
      const material: Material = init.material.kind === 'pdf'
        ? { ...init.material, returnedPages: new Set() }
        : { ...init.material, returnedCues: new Set() };
      const scope: AcpScope = {
        ...init, material, token: randomBytes(TOKEN_BYTES).toString('hex'), nonce: nonce(), activeTurn: null, mcpSessionId: null,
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

export type Guard = { ok: true } | { ok: false; code: 'OUT_OF_SCOPE' | 'NO_TURN' };

/** The tools each kind of material is read with; the MCP list tells the agent these, and the guard holds the rest to them. */
export const TOOLS_OF: Readonly<Record<Material['kind'], readonly TutorTool[]>> = {
  pdf: ['get_context', 'get_outline', 'read_pdf_pages'],
  time: ['get_context', 'get_outline', 'read_transcript'],
};

const inDocument = (n: number | undefined, pageCount: number): boolean => n === undefined || (Number.isInteger(n) && n >= 1 && n <= pageCount);

/** What a tool call asks for: this scope's item, a tool of its material, pages of the document (1-based) or a start inside the recording, and a question to answer. */
export function guardToolArgs(scope: AcpScope, tool: TutorTool, args: { item?: string; from?: number; to?: number; from_ms?: number; to_ms?: number }): Guard {
  // Checked first: with no answer to put it on, even a refusal cannot be recorded.
  if (scope.activeTurn === null) return { ok: false, code: 'NO_TURN' };
  if (args.item !== undefined && args.item !== scope.itemId) return { ok: false, code: 'OUT_OF_SCOPE' };
  const m = scope.material;
  if (!TOOLS_OF[m.kind].includes(tool)) return { ok: false, code: 'OUT_OF_SCOPE' };
  if (m.kind === 'pdf') {
    if (!inDocument(args.from, m.pageCount) || !inDocument(args.to, m.pageCount)) return { ok: false, code: 'OUT_OF_SCOPE' };
    return { ok: true };
  }
  // to_ms only cuts the window, so a start inside the recording is all that is asked of it.
  if (args.from_ms !== undefined && !(Number.isFinite(args.from_ms) && args.from_ms >= 0 && args.from_ms < m.durationMs)) return { ok: false, code: 'OUT_OF_SCOPE' };
  return { ok: true };
}

/** The passage a prompt carries comes from the revision this scope reads. */
export function guardPromptSelection(scope: Pick<AcpScope, 'revisionId'>, selection: TurnSelection | null): Guard {
  if (selection !== null && selection.anchor.revisionId !== scope.revisionId) return { ok: false, code: 'OUT_OF_SCOPE' };
  return { ok: true };
}
