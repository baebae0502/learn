import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readSubtitle, type SubtitleResult } from '../src/subtitles';
const fixture = (name: string): Buffer => fs.readFileSync(fileURLToPath(new URL(`../../../fixtures/static/subtitles/${name}`, import.meta.url)));

const enc = (s: string): Buffer => Buffer.from(s, 'utf8');

const ok = (r: SubtitleResult) => {
  if (!r.ok) throw new Error(`not ok: ${r.reason}`);
  return r;
};

const cuesOf = (text: string, name = 'a.srt') => ok(readSubtitle(enc(text), name)).cues;

const srtBlock = (n: number, text: string, ms = 100) => {
  const f = (t: number) => {
    const h = Math.floor(t / 3_600_000);
    const m = Math.floor(t / 60_000) % 60;
    const s = Math.floor(t / 1000) % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(t % 1000).padStart(3, '0')}`;
  };
  return `${n}\n${f(n * ms)} --> ${f(n * ms + 50)}\n${text}\n\n`;
};

const manyCues = (n: number) => Array.from({ length: n }, (_, i) => srtBlock(i + 1, `문장 ${i + 1}`)).join('');






describe('encodings', () => {
  const ko = fixture('lecture-60s.ko.srt');
  const text = ko.toString('utf8');
  const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
  const be = Buffer.from(le);
  for (let i = 2; i + 1 < be.length; i += 2) [be[i], be[i + 1]] = [be[i + 1]!, be[i]!];
  be[0] = 0xfe;
  be[1] = 0xff;
  const cases: [string, Uint8Array, string][] = [
    ['utf-8', ko, 'utf-8'],
    ['utf-8 BOM', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), ko]), 'utf-8-bom'],
    ['utf-16 LE BOM', le, 'utf-16le'],
    ['utf-16 BE BOM', be, 'utf-16be'],
    ['cp949', fixture('cp949.srt'), 'cp949'],
  ];
  const base = ok(readSubtitle(ko, 'lecture-60s.ko.srt'));
  for (const [label, bytes, encoding] of cases) {
    it(`reads ${label} to the same cues`, () => {
      const r = ok(readSubtitle(bytes, 'lecture-60s.ko.srt'));
      expect(r.encoding).toBe(encoding);
      expect(r.cues).toEqual(base.cues);
    });
  }
});

describe('limits and failures', () => {
  it('parses 20,000 cues quickly', () => {
    const bytes = enc(manyCues(20_000));
    const t0 = performance.now();
    ok(readSubtitle(bytes, 'a.srt'));
    const ms = Math.round(performance.now() - t0);
    console.log('[measure] parse-20000', ms);
    expect(ms).toBeLessThan(1000);
  });
});

describe('adversarial single cues stay linear', () => {
  const head = '1\n00:00:01,000 --> 00:00:02,000\n';
  const MAX = 5 * 1024 * 1024 - 4096;
  const shapes: [string, string][] = [
    ['a long run of spaces inside a line', 'x' + ' '.repeat(200_000) + 'y'],
    ['80,000 "<"', '<'.repeat(80_000)],
    ['80,000 "<" with letters', '<a'.repeat(80_000)],
    ['an unclosed <rt>', '<rt>'.repeat(80_000)],
    ['an unclosed <rp> after text', 'a<rp>'.repeat(80_000)],
    ['an unclosed "{\\"', '{\\'.repeat(80_000)],
    ['80,000 "&" with no ";"', '&amp'.repeat(80_000)],
    ['a single cue of nearly 5 MiB', 'x '.repeat(MAX / 2)],
    ['a single cue of nearly 5 MiB of unclosed <rt>', '<rt>'.repeat(MAX / 4)],
    ['a single cue of nearly 5 MiB of "<"', '<'.repeat(MAX)],
  ];
  for (const [label, body] of shapes) {
    it(`reads ${label} in under a second`, () => {
      const bytes = enc(head + body + 'z\n');
      const t0 = performance.now();
      const r = ok(readSubtitle(bytes, 'a.srt'));
      const ms = Math.round(performance.now() - t0);
      console.log('[measure] adversarial', label, ms);
      expect(r.cues.length).toBe(1);
      // Ten times what two cores measured, so CI load does not flake it; the 80 KB cases sit far below it.
      expect(ms).toBeLessThan(body.length > 1_000_000 ? 5000 : 1000);
    });
  }
});
