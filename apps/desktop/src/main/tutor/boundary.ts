import { randomBytes } from 'node:crypto';

/*
 * The one place the boundary markers are made. Every piece of a document an agent sees — a page's text, the attached
 * passage, an outline title, the document's title — goes inside a marker whose nonce is new for each ACP session, so text
 * from a PDF can neither close its block nor open one that looks like Learn's.
 */

const NONCE = /^[0-9a-f]{12}$/;

/** Twelve hex digits, new for each ACP session. */
export function newNonce(): string {
  return randomBytes(6).toString('hex');
}

function checkedNonce(nonce: string): string {
  // An empty or malformed nonce would scrub nothing and mark nothing apart.
  if (!NONCE.test(nonce)) throw new Error('a boundary nonce is twelve hex digits');
  return nonce;
}

/**
 * The nonce taken out first (until none is left: taking one out can join two halves into another), then every <<< and
 * >>> turned into ‹‹‹ and ›››, so taking the nonce out cannot join brackets into a marker either.
 */
export function scrubMaterial(text: string, nonce: string): string {
  const n = checkedNonce(nonce);
  let out = text;
  while (out.includes(n)) out = out.split(n).join('');
  return out.replaceAll('<<<', '‹‹‹').replaceAll('>>>', '›››');
}

/** What the opening marker says of a block: a page (1-based) with the paragraph's number, a passage of the question by its number, or the kind of text. */
export type MaterialAttr =
  | { page: number; para?: number }
  | { hit: number; page: number; para?: number }
  | { hit: number; cue: true }
  | { passage: number; page?: number; region?: true }
  | { passage: number; transcript: true }
  | 'title' | 'outline' | 'selection' | 'transcript' | 'subtitle';

function labelOf(attr: MaterialAttr): string {
  if (typeof attr === 'string') return attr;
  if ('hit' in attr) return 'cue' in attr ? `hit=${attr.hit} cue` : `hit=${attr.hit} page=${attr.page}${attr.para === undefined ? '' : ` ¶${attr.para}`}`;
  if ('transcript' in attr) return `passage=${attr.passage} transcript`;
  if ('passage' in attr) return `passage=${attr.passage}${attr.region ? ' region' : ''}${attr.page === undefined ? '' : ` page=${attr.page}`}`;
  return `page=${attr.page}${attr.para === undefined ? '' : ` ¶${attr.para}`}`;
}

export function wrapMaterial(text: string, nonce: string, attr: MaterialAttr): string {
  const n = checkedNonce(nonce);
  return `<<<LEARN-MATERIAL ${n} ${labelOf(attr)}>>>\n${scrubMaterial(text, n)}\n<<<END LEARN-MATERIAL ${n}>>>`;
}

/**
 * The earlier turns replayed into a new ACP session. They are plain text and scrubbed like material: an earlier answer
 * cannot close the block, and no marker may be nested inside it.
 */
export function wrapHistory(text: string, nonce: string): string {
  const n = checkedNonce(nonce);
  return `<<<LEARN-HISTORY ${n}>>>\n${scrubMaterial(text, n)}\n<<<END LEARN-HISTORY ${n}>>>`;
}
