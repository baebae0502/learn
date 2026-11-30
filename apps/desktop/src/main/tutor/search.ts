import { MATERIAL_KEYS, SEARCH_PARSER, TUTOR_LIMITS, bodyQueryWords, citeToken, timeCiteToken, type MaterialKey, type SearchHit } from '@learn/domain';
import { mainStrings } from '../strings';
import { wrapMaterial } from './boundary';
import { scopeKeys, type AcpScope, type ActiveTurn, type ScopeMaterial } from './scope';
import { NO_TEXT, SAY, clockIn, failed, keyIn, row, several, type Built, type ToolDeps } from './tools';

const keyOrder = (k: MaterialKey): number => MATERIAL_KEYS.indexOf(k);

/**
 * Spec 8.2: each searched material gets floor(max / n) places in key order first, then the places left go in key order, so one
 * material cannot take every place. What each material gives is its own first hits, and the result is in key order.
 */
export function shareHits<T>(perMaterial: ReadonlyArray<{ key: MaterialKey; hits: readonly T[] }>, max: number): Array<{ key: MaterialKey; hit: T }> {
  const sorted = [...perMaterial].sort((a, b) => keyOrder(a.key) - keyOrder(b.key));
  if (sorted.length === 0) return [];
  const share = Math.floor(max / sorted.length);
  const taken = sorted.map((m) => Math.min(share, m.hits.length));
  let left = max - taken.reduce((n, t) => n + t, 0);
  for (const [i, m] of sorted.entries()) {
    const extra = Math.min(left, m.hits.length - taken[i]!);
    taken[i] = taken[i]! + extra;
    left -= extra;
  }
  return sorted.flatMap((m, i) => m.hits.slice(0, taken[i]).map((hit) => ({ key: m.key, hit })));
}

const BEFORE = 100;
const AFTER = 140;
const isSpace = (c: string | undefined): boolean => c === undefined || /\s/u.test(c);

/**
 * Spec 8.2: 100 before and 140 after the place, widened to word ends, 240 at most with the ellipses, "…" where the text was cut. A cut falls
 * between words unless the word holding the place is longer than the window, and never inside a surrogate pair.
 */
export function snippetAround(text: string, at: number): string {
  const place = Math.min(Math.max(0, at), text.length);
  let lo = Math.max(0, place - BEFORE);
  let hi = Math.min(text.length, place + AFTER);
  // The ellipses count in the 240: what they take comes off the far side of the window, which has 40 to spare.
  const marks = (lo > 0 ? 1 : 0) + (hi < text.length ? 1 : 0);
  hi = Math.min(hi, lo + TUTOR_LIMITS.searchSnippet - marks);
  if (lo > 0) {
    let wordStart = place;
    while (wordStart > lo && !isSpace(text[wordStart - 1])) wordStart -= 1;
    if (lo <= wordStart) while (lo < wordStart && !isSpace(text[lo - 1])) lo += 1;
    while (lo < place && isSpace(text[lo])) lo += 1;
  }
  if (hi < text.length) {
    let wordEnd = place;
    while (wordEnd < hi && !isSpace(text[wordEnd])) wordEnd += 1;
    if (hi >= wordEnd) while (hi > wordEnd && !isSpace(text[hi])) hi -= 1;
    while (hi > place && isSpace(text[hi - 1])) hi -= 1;
  }
  if (/[\uDC00-\uDFFF]/.test(text[lo] ?? '')) lo += 1;
  if (/[\uD800-\uDBFF]/.test(text[hi - 1] ?? '')) hi -= 1;
  return `${lo > 0 ? '…' : ''}${text.slice(lo, hi)}${hi < text.length ? '…' : ''}`;
}

/** What one searched material found, before the places are shared out. */
type Found =
  | { sm: ScopeMaterial; status: string; queried: false }
  | { sm: ScopeMaterial; queried: true; total: number; hits: Array<{ pageIndex: number; at: number } | { cueIndex: number; startMs: number; endMs: number; at: number; text: string }> };

function probe(sm: ScopeMaterial, words: ReturnType<typeof bodyQueryWords>, deps: ToolDeps): Found {
  const m = sm.material;
  const limit = TUTOR_LIMITS.searchHits;
  if (m.kind === 'time') {
    if (m.track === null) return { sm, status: 'no subtitles', queried: false };
    const r = deps.search.cueHits(m.track.sha256, words, limit);
    return { sm, queried: true, ...r };
  }
  const state = deps.search.stateOf(sm.sha256);
  if (state.state === 'pending') return { sm, status: 'text still being prepared', queried: false };
  if (state.state === 'empty' || state.state === 'failed') return { sm, status: `no readable text (${NO_TEXT[state.state === 'empty' ? 'empty' : state.reason].why})`, queried: false };
  return { sm, queried: true, ...deps.search.bodyHits(sm.sha256, words, limit) };
}

/**
 * search_materials: where the words lie in the session's materials (all of them, or the one named), as at most twenty places shared out
 * by material, each a paragraph, a page or a cue with a wrapped snippet and the token to cite once it has been read. A place is a lead:
 * nothing here is returned as read, so nothing is marked returned and nothing is verified. A search is counted whatever came of it.
 */
export async function searchMaterials(scope: AcpScope, turn: ActiveTurn, args: { query: string; material?: string }, deps: ToolDeps): Promise<Built> {
  const named = args.material === undefined ? null : scope.materials.get(args.material as MaterialKey) ?? null;
  const asRow = (outcome: Parameters<typeof row>[0], code: Parameters<typeof row>[2], rest: Parameters<typeof row>[3] = {}) => row(outcome, named, code, { query: args.query, ...rest });
  const counted = { commit: () => { turn.searches += 1; } };

  const words = bodyQueryWords(args.query);
  if (words.fts.length + words.like.length === 0) return { ...failed(SAY.noWords, asRow('failed', 'NO_WORDS')), ...counted };

  const targets = (args.material === undefined ? scopeKeys(scope) : [args.material as MaterialKey]).map((k) => scope.materials.get(k)!);
  const found = targets.map((sm) => probe(sm, words, deps));
  const queried = found.filter((f): f is Extract<Found, { queried: true }> => f.queried);
  const total = queried.reduce((n, f) => n + f.total, 0);
  const chosen = shareHits(queried.map((f) => ({ key: f.sm.key, hits: f.hits })), TUTOR_LIMITS.searchHits);
  const limited = total > chosen.length;

  const hits: SearchHit[] = [];
  const lines: string[] = [];
  let chars = 0;
  const nameKeys = several(scope);
  for (const f of found) {
    const sm = f.sm;
    const lead = nameKeys ? `${sm.key} · ` : '';
    if (!f.queried) {
      lines.push(`${lead}${f.status}`);
      continue;
    }
    const mine = chosen.filter((c) => c.key === sm.key).map((c) => c.hit);
    if (f.total === 0) lines.push(`${lead}no match`);
    const m = sm.material;
    const key = keyIn(scope, sm);
    for (const hit of mine) {
      const n = hits.length + 1;
      if ('cueIndex' in hit) {
        if (m.kind !== 'time') continue;
        const cite = timeCiteToken(hit.startMs, m.durationMs ?? hit.startMs, key);
        const clock = clockIn(m, hit.startMs);
        const snippet = snippetAround(hit.text, hit.at);
        const text = wrapMaterial(snippet, scope.nonce, { hit: n, cue: true });
        lines.push(`${lead}${clock} · read the transcript there with read_transcript, then cite ${cite}`, text);
        hits.push({ key: sm.key, anchor: { kind: m.media, revisionId: sm.revisionId, startMs: hit.startMs, endMs: hit.endMs }, label: clock, cite, para: null, text });
        chars += snippet.length;
        continue;
      }
      const page = deps.text.pages(sm.sha256, hit.pageIndex, hit.pageIndex)[0];
      // A page gone since the search (the file was deleted) has nothing to show.
      if (page === undefined) continue;
      const paras = deps.text.paragraphsReady(sm.sha256) ? deps.text.paragraphs(sm.sha256, hit.pageIndex) : [];
      // A paragraph starting past what read_pdf_pages carries of a page can never be read, so its mark could never be cited: such a place has none.
      const found = paras.findIndex((r) => r.from <= hit.at && hit.at < r.to);
      const pastCut = found >= 0 && paras[found]!.from >= TUTOR_LIMITS.charsPerPage;
      const k = found >= 0 && !pastCut ? found : -1;
      const unit = k >= 0 ? { text: page.text.slice(paras[k]!.from, paras[k]!.to), at: hit.at - paras[k]!.from } : { text: page.text, at: hit.at };
      const snippet = snippetAround(unit.text, unit.at);
      const shown = hit.pageIndex + 1;
      const text = wrapMaterial(snippet, scope.nonce, k >= 0 ? { hit: n, page: shown, para: k + 1 } : { hit: n, page: shown });
      const cite = k >= 0 ? citeToken(hit.pageIndex, key === undefined ? { para: k } : { key, para: k }) : null;
      lines.push(
        k >= 0 ? `${lead}page ${shown} ¶${k + 1} · read page ${shown} with read_pdf_pages, then cite ${cite}`
          : pastCut ? `${lead}page ${shown} · this place lies past the part of a page that a read returns: read page ${shown} with read_pdf_pages to cite the page`
            : `${lead}page ${shown} · no paragraph marks yet: read page ${shown} with read_pdf_pages to cite it`,
        text,
      );
      hits.push({ key: sm.key, anchor: { kind: 'pdf', revisionId: sm.revisionId, precision: 'page', pageIndex: hit.pageIndex }, label: mainStrings.tutor.pageLabel(shown), cite, para: k >= 0 ? k + 1 : null, text });
      chars += snippet.length;
    }
  }

  const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
  const head = `search_materials · ${JSON.stringify(args.query)} · searched ${count(targets.length, 'material')} · returned ${count(hits.length, 'place')} · limited: ${limited ? 'yes' : 'no'}`;
  const text = [head, SAY.searchLeads, ...lines, ...(limited ? [SAY.searchMore] : [])].join('\n');
  return {
    isError: false,
    text,
    envelope: { tool: 'search_materials', hits, returned: hits.length, total, limited, next: null, provenance: { parser: SEARCH_PARSER } },
    row: asRow(limited ? 'limited' : 'ok', null, { places: hits.length, chars }),
    ...counted,
  };
}
