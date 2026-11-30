import { MARK_END, MARK_START } from './body-search';

// The snippet marks and the control characters other than whitespace are deleted, not turned into spaces: a mark inside a
// word must not split it, and deleting first leaves no double space behind.
const DROPPED = new RegExp(`[${MARK_START}${MARK_END}]|(?![\\t\\n\\v\\f\\r])\\p{Cc}`, 'gu');

/** One page's raw text as it is stored (spec 5.4). */
export function cleanPageText(raw: string): string {
  return raw
    .replace(DROPPED, '')
    .replace(/(\p{L})-\n(\p{L})/gu, '$1$2')
    .replace(/\s+/gu, ' ')
    .trim()
    .normalize('NFC');
}

/** Main's own guard on what the worker sent: the snippet marks gone, cut at the limit without splitting a surrogate pair. */
export function guardStoredText(text: string, maxChars: number): string {
  const clean = text.replaceAll(MARK_START, '').replaceAll(MARK_END, '');
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, maxChars);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * `cleanPageText` with where each kept character came from: `map[i]` is the raw offset of `text[i]` and
 * `map[text.length]` is `raw.length`. The steps and their order are cleanPageText's; a composed character points at the
 * first raw character of the group it was composed from, and the map never shrinks.
 */
export function cleanPageTextMap(raw: string): { text: string; map: number[] } {
  // 1. Deleted characters.
  const gone = new Uint8Array(raw.length);
  for (const m of raw.matchAll(DROPPED)) gone.fill(1, m.index, m.index + m[0].length);
  let s1 = '';
  const o1: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (gone[i] === 1) continue;
    s1 += raw[i];
    o1.push(i);
  }
  // 2. A word broken at a line end is joined: the letters before and after stay, the hyphen and the line end go.
  let s2 = '';
  const o2: number[] = [];
  const keep = (from: number, to: number): void => {
    for (let i = from; i < to; i++) {
      s2 += s1[i];
      o2.push(o1[i]!);
    }
  };
  let at = 0;
  for (const m of s1.matchAll(/(\p{L})-\n(\p{L})/gu)) {
    keep(at, m.index + m[1]!.length);
    const second = m.index + m[1]!.length + 2;
    keep(second, second + m[2]!.length);
    at = second + m[2]!.length;
  }
  keep(at, s1.length);
  // 3. Whitespace runs become one space, standing where the run began; 4. the outer spaces go.
  let s3 = '';
  const o3: number[] = [];
  for (let i = 0; i < s2.length; i++) {
    if (/\s/u.test(s2[i]!)) {
      if (s3.endsWith(' ')) continue;
      s3 += ' ';
    } else s3 += s2[i];
    o3.push(o2[i]!);
  }
  const lead = s3.startsWith(' ') ? 1 : 0;
  const end = s3.length - lead > 0 && s3.endsWith(' ') ? s3.length - 1 : s3.length;
  s3 = s3.slice(lead, end);
  const trimmed = o3.slice(lead, end);
  // 5. NFC one grapheme at a time, so a composed character still knows where it began.
  let text = '';
  const map: number[] = [];
  for (const { segment, index } of segmenter.segment(s3)) {
    const composed = segment.normalize('NFC');
    text += composed;
    for (let k = 0; k < composed.length; k++) map.push(trimmed[index]!);
  }
  const whole = cleanPageText(raw);
  if (text !== whole) {
    // Normalising across a grapheme boundary is rare; the text is then the whole-text one and each character keeps a place
    // no later than its true one.
    text = whole;
    map.length = 0;
    for (let i = 0; i < whole.length; i++) map.push(trimmed[Math.min(i, trimmed.length - 1)] ?? raw.length);
  }
  map.push(raw.length);
  return { text, map };
}
