import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COMMANDS, ERROR_COPY, LIBRARY_COLUMNS, RESTORE_COPY } from '@learn/domain';
import { mainStrings } from '../../../main/strings';
import { t } from './index';

/** Every string reachable from `t` (functions are called with sample arguments), plus the command labels. */
function collect(node: unknown, at: string, out: Array<{ at: string; text: string }>): void {
  if (typeof node === 'string') out.push({ at, text: node });
  else if (typeof node === 'function') {
    const fn = node as (...args: unknown[]) => unknown;
    collect(fn(...Array.from({ length: fn.length }, () => 3)), `${at}()`, out);
  } else if (Array.isArray(node)) node.forEach((v, i) => collect(v, `${at}[${i}]`, out));
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) collect(v, `${at}.${k}`, out);
}
const copy: Array<{ at: string; text: string }> = [];
collect(t, 't', copy);
// Main's own copy module (native dialogs, messages that reach the screen): the same rules as the renderer's (review minor 7).
collect(mainStrings, 'mainStrings', copy);
// The sentences toLearnError gives an engine's error (packages/domain/src/errors.ts): toasts and notices show them.
collect(ERROR_COPY, 'errorCopy', copy);
collect(RESTORE_COPY, 'restoreCopy', copy);
for (const c of COMMANDS) {
  copy.push({ at: `command ${c.id}`, text: c.label });
  // A toggle's state labels are menu, palette and tooltip names too.
  for (const [pane, names] of Object.entries(c.stateLabels ?? {})) {
    for (const [state, text] of Object.entries(names ?? {})) copy.push({ at: `command ${c.id} ${pane}.${state}`, text });
  }
  // A count label is a palette and button name too (중복 N묶음 모두 정리).
  if (c.countLabel?.duplicateGroups) copy.push({ at: `command ${c.id} count`, text: c.countLabel.duplicateGroups(3) });
  if (c.countLabel?.selection) copy.push({ at: `command ${c.id} selection count`, text: c.countLabel.selection(3) });
}
// The table's column names (the header and main's column menu both show them) come from the domain catalogue.
for (const c of LIBRARY_COLUMNS) copy.push({ at: `column ${c.id}`, text: c.label });

/** Renderer sources (no tests) under src/, relative paths. */
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function sources(): string[] {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) files.push(path.relative(SRC, p));
    }
  };
  walk(SRC);
  return files.sort();
}
const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8');

/**
 * 해요체 endings: a sentence-final 요 (있어요, 됐어요, 좋네요, 그렇군요; also before "," or ")") or 죠. The polite
 * imperative "-세요" (다시 시도하세요) is 합니다체 here: design-spec 9 and 6 use it, and so do the mockups (SDD ruling
 * C-3/R-7). Nouns ending in 요 (필요, 중요 …) are removed first, so 필요해요 is still caught.
 */
const YO_NOUNS = /필요|중요|주요|개요|수요/g;
const HAEYO = /(?<!세)요(?=[.!?,)\s]|$)|죠(?=[.!?,)\s]|$)/;
const isHaeyo = (text: string): boolean => HAEYO.test(text.replace(YO_NOUNS, ''));

// Same rules as the mockups' copyLint (docs/design/mockups/assets/mockup.js).
const DETERMINER = /(?:^|[\s(‘“])(이|그|저|새|다른|각|모든|어느) (?=[가-힣])/;
const COMPOUNDS = ['쪽 번호', '디스크 공간', '필기와 태그', '지운 것', '새 위치', 'G 단백질', '새 컬렉션', '어느 쪽', '원본 파일', '자막 파일', '현재 위치', '본문 일치', '읽은 대본', '동영상 화면', '지금 화면', '붙인 화면', '전체 질문', '질문 달기', '문장 붙이기', '영역 붙이기', '연결 도구', '자료 더하기', '이 세션', '필기 색', '필기 도구', '필기 칸', '시간 메모', '정지 화면', '확인 문제', '임시 내보내기', '필기 내보내기', '펜 필기', '노트 제안'];
const INTERNAL = /SHA-256|해시|staging|관리형|경로만 기록/;
/** The technical values design-spec 9 allows, in the item panel's file section only; nothing else may say them. */
const TECHNICAL_COPY = new Set(['t.inspector.fileSha', 't.inspector.copySha']);
const show = (s: { at: string; text: string }) => `${s.at}: ${s.text}`;

describe('UI copy (design-spec 4, 9)', () => {
  it('binds determiner + noun and the listed compounds with U+00A0', () => {
    expect(copy.filter((s) => DETERMINER.test(s.text) || COMPOUNDS.some((c) => s.text.includes(c))).map(show)).toEqual([]);
  });
  it('binds kind + count ("필기 12개", spec 17) with U+00A0', () => {
    expect(copy.filter((s) => /필기 [0-9]+개/.test(s.text)).map(show)).toEqual([]);
  });
  it('keeps "찾을 수" of the item panel\'s note on one line, as "가져올 수" is kept elsewhere', () => {
    expect(t.inspector.noInfo).toContain('찾을\u00a0수');
  });
  it('tells 해요체 from 합니다체 and the -세요 imperative', () => {
    expect(['다시 시도하세요.', '선택하세요', '확인하세요, 그다음', '필요합니다.', '중요 표시', '요약', '요청을 보냈습니다.'].filter(isHaeyo)).toEqual([]);
    const haeyo = ['열 수 있어요.', '됐어요', '있어요, 그리고', '(열 수 있어요)', '그렇죠', '그렇죠?', '좋네요', '그렇군요.', '필요해요.', '중요해요'];
    expect(haeyo.filter((s) => !isHaeyo(s))).toEqual([]);
  });
  it('uses 합니다체, never 해요체', () => {
    expect(copy.filter((s) => isHaeyo(s.text)).map(show)).toEqual([]);
  });
  it('has no internal jargon (the file section\'s SHA-256 aside)', () => {
    expect(copy.filter((s) => INTERNAL.test(s.text) && !TECHNICAL_COPY.has(s.at)).map(show)).toEqual([]);
    // The allow-list names live strings only: a renamed key cannot leave a stale exception behind.
    expect([...TECHNICAL_COPY].filter((at) => !copy.some((s) => s.at === at))).toEqual([]);
  });
  it('no renderer source shows a phase placeholder such as "P3 단계"', () => {
    expect(sources().filter((f) => /P[0-9]\s*단계/.test(read(f)))).toEqual([]);
  });
});

/**
 * ‘<이름>’ + 조사 is one 어절 (design-spec 4): keep-all still breaks after a closing quote, so U+2060 sits between ’ and the
 * particle. A ’ right before a Hangul syllable is a break opportunity; one before U+2060 is not. The same for a symbol a sentence
 * names as a word (↩ + 로: "입력창에서 ↩로 보내세요"), whose particle would otherwise start the next line.
 */
const QUOTE_THEN_HANGUL = /’(?=[가-힣])/;
const SYMBOL_THEN_HANGUL = /[’↩⌘⌥⇧⌃](?=[가-힣])/;
describe('a closing quote keeps its particle (design-spec 4)', () => {
  it('no copy string has ’ right before a Hangul syllable', () => {
    expect(copy.filter((s) => QUOTE_THEN_HANGUL.test(s.text)).map(show)).toEqual([]);
  });
  it('no copy string has a key symbol right before a Hangul syllable', () => {
    expect(copy.filter((s) => SYMBOL_THEN_HANGUL.test(s.text)).map(show)).toEqual([]);
    expect(SYMBOL_THEN_HANGUL.test('입력창에서 ↩로 보내세요')).toBe(true);
    expect(SYMBOL_THEN_HANGUL.test('입력창에서 ↩\u2060로 보내세요')).toBe(false);
  });
  it.each([
    ['the empty collection', t.organize.empty.collectionBody('6장 · 신호 전달'), '’⁠로 끌어'],
    ['the import toast', t.toast.importedInto('6장 · 신호 전달', 1), '’⁠에 자료'],
    ['the link toast', t.toast.linkedInto('학회 준비', 2), '’⁠에 자료'],
    ['the toast for items already there', t.toast.filedExisting('학회 준비', 2), '’⁠에 넣었습니다'],
    ['the drop overlay title', t.drop.titleInto('분자생물학'), '’⁠으로 가져오기'],
    ['the search no-results title', t.library.searchEmptyTitle('형광'), '’⁠과 일치'],
    ['the search no-results body in a collection', t.library.searchEmptyBody('형광 현미경', 0, false), '’⁠의 '],
    ['the palette no-results title', t.palette.emptyTitle('세포'), '’⁠와 일치'],
    ['the trash toast for one item', t.trash.movedOne('통계'), '’⁠를 휴지통'],
    ['the restore toast for one item', t.trash.restoredOne('통계'), '’⁠를 복원'],
    ['the purge sheet title for one item', t.sheets.purge.titleItems(1, '통계'), '’⁠를 영구히'],
    ['the m-6 partial removal toast', t.organize.panel.removedPart('통계', 1), '’⁠에서 자료'],
    ['the tag merge detail', t.organize.tags.mergeDetail('수용체', '중요'), '’⁠로 옮겨지고'],
    ['the panel\'s removal toast', t.organize.panel.removed('통계', 1), '’⁠에서 자료'],
    ['the drop toast', t.organize.dnd.moved(2, '실험 노트'), '’⁠로 옮겼습니다'],
  ])('%s: U+2060 between ’ and the particle', (_, text, joined) => {
    expect(text).toContain(joined);
    expect(text).not.toMatch(QUOTE_THEN_HANGUL);
  });
});

/**
 * Main files whose Korean is sample data, not copy: the testing menu's (main's tests check that nothing shipped imports
 * it) and the fake agent's answers, a sample of model output (the packaged app leaves the fake out).
 */
const SAMPLE_COPY = ['apps/desktop/src/main/menu/testing.ts', 'apps/desktop/src/main/tutor/fake-agent/fake-agent.ts'];

/**
 * Korean string literals of the main process and the library package (no tests, comments removed first): error
 * messages become toasts and notices, dialog titles, buttons and filter names are on screen too (N-3, C-4).
 */
function mainProcessCopy(): Array<{ at: string; text: string }> {
  const root = path.resolve(SRC, '../../../../..');
  const out: Array<{ at: string; text: string }> = [];
  const literal = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
  for (const dir of ['apps/desktop/src/main', 'packages/library/src']) {
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && !SAMPLE_COPY.includes(path.relative(root, p))) {
          const code = fs.readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
          for (const m of code.matchAll(literal)) {
            const text = m[1] ?? m[2] ?? m[3] ?? '';
            if (/[가-힣]/.test(text)) out.push({ at: path.relative(root, p), text });
          }
        }
      }
    };
    walk(path.join(root, dir));
  }
  return out;
}

describe('main-process and library copy users see (N-3, C-4)', () => {
  const main = mainProcessCopy();
  it('main\'s strings module is collected with the renderer copy (the settings window\'s folder dialog and its checks)', () => {
    const fromMain = copy.filter((s) => s.at.startsWith('mainStrings.'));
    expect(fromMain.map((s) => s.text)).toEqual(expect.arrayContaining(['라이브러리 폴더 선택', '다시 시작', '취소']));
    expect(fromMain.some((s) => s.text.includes('쓸 수 없습니다'))).toBe(true);
  });
  it('finds the copy (the walk reaches both trees)', () => {
    expect(main.some((s) => s.at.startsWith(path.join('apps', 'desktop', 'src', 'main')))).toBe(true);
    expect(main.some((s) => s.at.startsWith(path.join('packages', 'library', 'src')))).toBe(true);
  });
  it('binds determiner + noun and the listed compounds with U+00A0', () => {
    expect(main.filter((s) => DETERMINER.test(s.text) || COMPOUNDS.some((c) => s.text.includes(c))).map(show)).toEqual([]);
  });
  it('uses 합니다체, never 해요체', () => {
    expect(main.filter((s) => isHaeyo(s.text)).map(show)).toEqual([]);
  });
  it('has no internal jargon', () => {
    expect(main.filter((s) => INTERNAL.test(s.text)).map(show)).toEqual([]);
  });  it('main keeps its Korean copy in main/strings.ts: no Korean literal anywhere else in main (spec §8)', () => {
    const own = path.join('apps', 'desktop', 'src', 'main', 'strings.ts');
    const inline = main.filter((s) => s.at.startsWith(path.join('apps', 'desktop', 'src', 'main')) && s.at !== own);
    expect(inline.map(show)).toEqual([]);
  });
});
