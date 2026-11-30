import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Cite } from '@learn/domain';
import { CitationChip, type CiteState } from './CitationChip';

// The tooltip's own store reads the window; its words are what is tested here, so a stand-in carries them as an attribute.
vi.mock('../ui/Tooltip', () => ({ Tooltip: ({ label, children }: { label: string; children: unknown }) => createElement('span', { 'data-tip': label }, children as never) }));

const time: Cite = { key: 'A', kind: 'time', atMs: 1_100_000 };
const html = (cite: Cite, state: CiteState, durationMs = 3_130_000) => renderToStaticMarkup(createElement(CitationChip, { cite, state, durationMs }));

describe('the time chip', () => {
  it('a pressable one is named by its clock, with the clock beside data-time', () => {
    const out = html(time, { kind: 'go', onPress: () => {} });
    expect(out).toContain('data-cite="go"');
    expect(out).toContain('data-time="18:20"');
    expect(out).toContain('data-tip="18:20 지점으로 이동"');
    expect(out).toContain('<span class="num">18:20</span>');
    expect(out).not.toContain('data-page');
  });
  it('one whose revision cannot be found is a disabled link, dimmed, with its clock as its name (its tooltip is the revision\'s words)', () => {
    const out = html(time, { kind: 'lost' });
    expect(out).toContain('data-cite="lost"');
    expect(out).toContain('aria-disabled="true"');
    expect(out).toContain('is-disabled');
    expect(out).toContain('18:20');
    expect(out).toContain('data-tip="이&nbsp;시간이 있던 판본을 찾을 수 없습니다"'.replace('&nbsp;', '\u00a0'));
  });
  it('the clock takes the material\'s form: h:mm:ss from an hour', () => {
    expect(html({ key: 'A', kind: 'time', atMs: 3_723_000 }, { kind: 'checking' }, 7_200_000)).toContain('data-time="1:02:03"');
  });
  it('a time not read says 출처 없음 without a clock; a page chip stays as it was', () => {
    const out = html(time, { kind: 'none', outside: false });
    expect(out).toContain('출처 없음');
    expect(out).toContain('is-unverified');
    expect(out).toContain('data-tip="확인되지 않은 인용 · 튜터가 가리킨 18:20 대본을 이번 답에서 읽지 않았습니다"');
    expect(html(time, { kind: 'none', outside: true })).toContain('data-tip="확인되지 않은 인용 · 이\u00a0자료는 52:10까지입니다"');
    const page = html({ key: 'A', kind: 'page', pageIndex: 41, para: null }, { kind: 'go', onPress: () => {} });
    expect(page).toContain('data-page="42"');
    expect(page).toContain('42쪽');
  });
  it('a time cite where the material has no length (a PDF conversation) says the generic not-read reason, never "이 자료는 0:00까지입니다"', () => {
    const out = html(time, { kind: 'none', outside: true }, 0);
    expect(out).toContain('data-tip="확인되지 않은 인용 · 튜터가 가리킨 18:20 대본을 이번 답에서 읽지 않았습니다"');
    expect(out).not.toContain('0:00까지');
  });
  it('a lost chip dims its label, not the chip (its focus ring keeps full strength)', () => {
    expect(html(time, { kind: 'lost' })).toContain('<span class="cite-label num">18:20</span>');
  });
});

describe('the 출처 없음 tooltip of a page chip', () => {
  const page = (para: number | null): Cite => ({ key: 'A', kind: 'page', pageIndex: 41, para });
  it('a paragraph that was never read names the paragraph, not the page', () => {
    expect(html(page(3), { kind: 'none', outside: false })).toContain('data-tip="확인되지 않은 인용 · 튜터가 가리킨 42쪽 문단 3을 이번 답에서 읽지 않았습니다"');
    // The positive control: a page cite without a paragraph still says the page was not read, and a page past the end still says so.
    expect(html(page(null), { kind: 'none', outside: false })).toContain('튜터가 42쪽을 가리켰지만 이번 답에서 그 쪽을 읽지 않았습니다');
    expect(html(page(3), { kind: 'none', outside: true })).toContain('data-tip="확인되지 않은 인용 · 42쪽은');
  });
});
