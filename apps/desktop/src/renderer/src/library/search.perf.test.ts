import { describe, expect, it } from 'vitest';
import type { LibraryItem, SearchText } from '@learn/domain';
import { buildSearchIndex, search } from './search';
let seq = 0;

const item = (over: Partial<LibraryItem> & { title: string }): LibraryItem => {
  seq += 1;
  const id = `id-${seq}`;
  return {
    id, type: 'pdf', mime: 'application/pdf', size: 1, storageMode: 'managed', availability: 'available', assetId: `a-${id}`, revisionId: `r-${id}`,
    originalName: `${id}.pdf`, createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z', creators: [], year: null,
    publisher: null, progress: null, openedAt: null, ...over,
  };
};

const SIGNAL = item({ title: '세포 신호 전달 개요', creators: ['김철수'], year: 2024, publisher: '분자생물학회', originalName: 'cell-signal.pdf' });

const FOLD = item({ title: '단백질 접힘 강의 노트', creators: ['이영희', 'Lee'], year: 2023, publisher: 'Learn Press', originalName: '한글 경로 (테스트) #1.pdf' });

const BAYES = item({ title: 'Intro to Bayesian Inference', creators: ['Jane Smith'], year: 2021, originalName: 'sample-h264-aac.mp4' });

const PHOTO = item({ title: '광합성 명반응', originalName: 'photo.mp4' });

const JOINED = item({ title: '세포신호전달', originalName: 'joined.pdf' });

const PRACTICE = item({ title: '가져오기 연습', originalName: 'practice.pdf' });

const ITEMS = [SIGNAL, FOLD, BAYES, PHOTO, JOINED, PRACTICE];

const TEXTS: SearchText[] = [{ id: SIGNAL.id, abstract: '수용체가 신호를 증폭하는 과정을 다룹니다.', extra: '시험 범위' }];

const index = buildSearchIndex(ITEMS, TEXTS);

/** The titles a query finds, in list order; null for an empty query (no filtering). */

const found = (q: string, i = index, items = ITEMS) => {
  const r = search(i, q);
  return r === null ? null : items.filter((x) => r.ids.has(x.id)).map((x) => x.title);
};

const mark = (q: string, it: LibraryItem, i = index) => search(i, q)?.titleMatches.get(it.id) ?? null;





/** A 10,000-item library: Korean and English titles, 1–4 creators, publishers, years; 30 % with an abstract. */

function library(n: number): { items: LibraryItem[]; texts: SearchText[] } {
  let s = 42;
  const rand = () => (s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
  const KO = ['세포', '신호', '전달', '단백질', '접힘', '효소', '반응', '속도론', '열역학', '광합성', '명반응', '암반응', '유전자', '발현', '조절', '강의', '노트', '요약', '정리', '실험'];
  const EN = ['Linear', 'Algebra', 'Bayesian', 'Inference', 'Signal', 'Protein', 'Kinetics', 'Notes', 'Lecture', 'Review'];
  const NAMES = ['김철수', '이영희', '박민수', '최지우', 'Jane Smith', 'John Doe', 'Lee', 'Kim'];
  const PUBLISHERS = ['분자생물학회', 'Learn Press', 'MIT Press', '대한화학회', null];
  const items: LibraryItem[] = [];
  const texts: SearchText[] = [];
  for (let k = 0; k < n; k++) {
    const words = Array.from({ length: 3 + Math.floor(rand() * 4) }, () => (rand() < 0.7 ? pick(KO) : pick(EN)));
    const it = item({
      title: words.join(' '),
      creators: Array.from({ length: 1 + Math.floor(rand() * 4) }, () => pick(NAMES)),
      year: 1990 + Math.floor(rand() * 36),
      publisher: pick(PUBLISHERS),
      originalName: `${words[0]}-${k}.pdf`,
    });
    items.push(it);
    if (rand() < 0.3) texts.push({ id: it.id, abstract: Array.from({ length: 150 }, () => pick(KO)).join(' '), extra: rand() < 0.5 ? '시험 범위' : null });
  }
  return { items, texts };
}



describe('quick search at 10,000 items (spec 9: input → paint p95 ≤ 50 ms; this is the search part of it)', () => {
  it('builds its index in well under a second and answers typing-like queries far inside the budget', () => {
    const { items, texts } = library(10_000);
    const t0 = performance.now();
    const big = buildSearchIndex(items, texts);
    const buildMs = performance.now() - t0;
    // The keystrokes of 신호 전달 through an IME, 초성, Latin letters, a year, words of the long fields, AND.
    const queries = ['ㅅ', '시', '신', '신ㅎ', '신호', '신호 ', '신호 ㅈ', '신호 저', '신호 전', '신호 전ㄷ', '신호 전달', 'ㅅㅎ', 'ㅅㅎㅈㄷ', 'b', 'ba', 'bay', 'baye', 'bayes', '2024', '증폭', '시험', '김철수 효소', 'press 2001', 'ㄱ', '갖'];
    const times: number[] = [];
    for (let round = 0; round < 4; round++) {
      for (const q of queries) {
        const t = performance.now();
        search(big, q);
        times.push(performance.now() - t);
      }
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.floor(times.length * 0.95)]!;
    expect(buildMs).toBeLessThan(2_000); // generous for CI; a few hundred ms locally at most
    expect(p95).toBeLessThan(40); // generous for CI; single-digit ms locally
  });
});
