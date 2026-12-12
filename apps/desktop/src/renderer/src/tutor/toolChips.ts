import type { MaterialKey, ToolChip, ToolOutcome } from '@learn/domain';

/**
 * One chip over an answer that the tool chip row draws today (spec 8.3): what Learn's tools did in this turn. `from` and `to` are 0-based
 * page indexes. A read's `key` is the material it was of (null where the record has none).
 */
export type ReadChipView =
  | { kind: 'selection' | 'position' | 'outline' | 'refused' | 'unread' | 'noTranscript' | 'transcriptUnread' }
  | { kind: 'read' | 'reading'; from: number; to: number; key: MaterialKey | null }
  // A time material's reads (K36): the milliseconds a read_transcript returned, 0-based like the cues'.
  | { kind: 'transcript'; fromMs: number; toMs: number; key: MaterialKey | null }
  | { kind: 'transcriptReading'; fromMs: number; key: MaterialKey | null }
  // A refused proposal (spec 13.5 끝, P-9): a place this answer had not read, the answer's budget of proposals.
  | { kind: 'proposeRefused' } | { kind: 'proposeLimit' };

/**
 * The chips of a search (spec 8.6): its query and the places it found (`key`: the one material it named, null for all of the session's),
 * running, with none, and the neutral chip of the budget that was used up.
 */
export type SearchChipView =
  | { kind: 'search'; query: string; places: number; key: MaterialKey | null }
  | { kind: 'searching' | 'searchNone'; query: string }
  | { kind: 'searchLimit' };

/** Every chip a turn can have. */
export type ChipView = ReadChipView | SearchChipView;

/** The outcomes that returned what was asked: pages read (a duplicate too — spec 5.2), the context, the outline. */
const DONE: ReadonlySet<ToolOutcome> = new Set<ToolOutcome>(['ok', 'limited', 'duplicate']);

/** Runs that overlap or touch, joined, in order; `gap` is how far apart two still touch (a page: the next one; a time range: none). */
function runs(spans: ReadonlyArray<readonly [number, number]>, gap = 1): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && from <= last[1] + gap) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/**
 * The chips of a turn's tool records, in the order each kind first came: get_context by whether the question carried a
 * selection, the outline, every page read joined into runs where the first read of its material was (a run never crosses materials), a
 * refusal, a read that returned no pages (a transcript's: no subtitles when that was why, else not read — a malformed call on a recording
 * that has subtitles must not say it has none). Each kind once; a search once per query and material (spec 8.6): its places, none, or
 * the budget's neutral chip, and an out-of-scope one is the refusal; a proposal only when it was refused (spec 13.5): "제안을 받지 않음",
 * the budget's neutral chip, or the refusal. `running` (a call not yet recorded) adds "N쪽 읽는 중" or "찾는 중";
 * a context or outline call is too quick to show.
 */
export function mergeChips(chips: readonly ToolChip[], running: ToolChip | null = null): ChipView[] {
  const order: Array<ChipView | { group: 'reads' | 'heard'; key: MaterialKey | null }> = [];
  const seen = new Set<string>();
  const once = (id: string, view: (typeof order)[number]) => {
    if (seen.has(id)) return;
    seen.add(id);
    order.push(view);
  };
  const read = new Map<MaterialKey | null, Array<[number, number]>>();
  const heard = new Map<MaterialKey | null, Array<[number, number]>>();
  const add = (into: typeof read, key: MaterialKey | null, span: [number, number]) => into.set(key, [...(into.get(key) ?? []), span]);
  for (const c of chips) {
    // A proposal shows as its card, so an ok one has no chip; nor has a bad call (P-9), whose result the model reads and the user was not
    // offered anything. A refusal is a chip: a place this answer had not read, the budget, or out of scope (the refusal chip, a read's too).
    if (c.tool === 'propose') {
      if (c.outcome !== 'refused') continue;
      if (c.errorCode === 'UNVERIFIED_PLACE') once('proposeRefused', { kind: 'proposeRefused' });
      else if (c.errorCode === 'PROPOSAL_BUDGET') once('proposeLimit', { kind: 'proposeLimit' });
      else if (c.errorCode === 'OUT_OF_SCOPE') once('refused', { kind: 'refused' });
      continue;
    }
    if (c.tool === 'search_materials') {
      if (c.outcome === 'refused') {
        if (c.errorCode === 'SEARCH_BUDGET') once('searchLimit', { kind: 'searchLimit' });
        else once('refused', { kind: 'refused' });
      } else if (DONE.has(c.outcome) && c.query !== null) {
        once(`search:${c.key ?? ''}:${c.query}`, (c.places ?? 0) > 0 ? { kind: 'search', query: c.query, places: c.places!, key: c.key } : { kind: 'searchNone', query: c.query });
      }
    } else if (c.outcome === 'refused') once('refused', { kind: 'refused' });
    else if (c.tool === 'read_transcript') {
      if (DONE.has(c.outcome) && c.msFrom !== null) {
        once(`heard:${c.key ?? ''}`, { group: 'heard', key: c.key });
        add(heard, c.key, [c.msFrom, c.msTo ?? c.msFrom]);
      } else if (c.errorCode === 'NO_TRANSCRIPT') once('noTranscript', { kind: 'noTranscript' });
      else once('transcriptUnread', { kind: 'transcriptUnread' });
    } else if (c.tool === 'read_pdf_pages') {
      if (DONE.has(c.outcome) && c.pageFrom !== null) {
        once(`reads:${c.key ?? ''}`, { group: 'reads', key: c.key });
        add(read, c.key, [c.pageFrom, c.pageTo ?? c.pageFrom]);
      } else once('unread', { kind: 'unread' });
    } else if (DONE.has(c.outcome)) {
      if (c.tool === 'get_outline') once('outline', { kind: 'outline' });
      else once('context', { kind: c.withSelection ? 'selection' : 'position' });
    }
  }
  const views = order.flatMap((v): ChipView[] => {
    if (!('group' in v)) return [v];
    // Time ranges that touch (the one's end is the other's start) are one read: the cues of both were read in one stretch.
    return v.group === 'reads'
      ? runs(read.get(v.key) ?? []).map(([from, to]) => ({ kind: 'read', from, to, key: v.key }))
      : runs(heard.get(v.key) ?? [], 0).map(([fromMs, toMs]) => ({ kind: 'transcript', fromMs, toMs, key: v.key }));
  });
  if (running?.tool === 'search_materials' && running.query !== null) views.push({ kind: 'searching', query: running.query });
  if (running?.tool === 'read_transcript' && running.msFrom !== null) views.push({ kind: 'transcriptReading', fromMs: running.msFrom, key: running.key });
  if (running?.tool === 'read_pdf_pages' && running.pageFrom !== null) views.push({ kind: 'reading', from: running.pageFrom, to: running.pageTo ?? running.pageFrom, key: running.key });
  return views;
}
