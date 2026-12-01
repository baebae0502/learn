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
    expect(html(page(2), { kind: 'none', outside: false })).toContain('data-tip="확인되지 않은 인용 · 튜터가 가리킨 42쪽 문단 3을 이번 답에서 읽지 않았습니다"');
    // The positive control: a page cite without a paragraph still says the page was not read, and a page past the end still says so.
    expect(html(page(null), { kind: 'none', outside: false })).toContain('튜터가 42쪽을 가리켰지만 이번 답에서 그 쪽을 읽지 않았습니다');
    expect(html(page(3), { kind: 'none', outside: true })).toContain('data-tip="확인되지 않은 인용 · 42쪽은');
  });
});

describe('the paragraph chip and the material mark (spec 6.9, 7.7)', () => {
  const para: Cite = { key: 'B', kind: 'page', pageIndex: 41, para: 2 };
  const withMaterial = (cite: Cite, state: CiteState, material: { title: string } | null) => renderToStaticMarkup(createElement(CitationChip, { cite, state, material }));
  it('says "42쪽 ¶3", goes to "42쪽 문단 3으로 이동", and is named by its letter and its words', () => {
    const out = withMaterial(para, { kind: 'go', onPress: () => {} }, null);
    expect(out).toContain('<span class="num">42쪽\u00a0¶3</span>');
    expect(out).toContain('data-tip="42쪽\u00a0문단\u00a03으로 이동"');
    expect(out).toContain('data-para="3"');
    expect(out).not.toContain('material-badge');
    const keyed = withMaterial(para, { kind: 'go', onPress: () => {} }, { title: '세포막 강의' });
    // Named by its content: the letter, a word space of its own and the words ("B 42쪽 ¶3"), which is what is seen.
    expect(keyed).not.toContain('aria-label');
    expect(keyed).toContain('<span class="badge-gap"> </span><span class="num">42쪽\u00a0¶3</span>');
    expect(keyed).toContain('data-testid="material-badge"');
    expect(keyed).toContain('data-tip="B · 세포막 강의 · 42쪽\u00a0문단\u00a03으로 이동"');
  });
  it('the unverified chip takes main\'s reason as its tooltip and carries no letter', () => {
    const out = withMaterial(para, { kind: 'none', outside: true, tip: '확인되지 않은 인용 · B\u00a0자료는 이\u00a0세션에서 뺐습니다' }, { title: 'x' });
    expect(out).toContain('data-tip="확인되지 않은 인용 · B\u00a0자료는');
    expect(out).not.toContain('material-badge');
  });
});

describe('a verified cite whose material has left the session', () => {
  it('is not pressable and its tooltip names the material\'s state; a lost chip with no reason keeps the revision words', () => {
    const cite: Cite = { key: 'B', kind: 'page', pageIndex: 1, para: null };
    const out = renderToStaticMarkup(createElement(CitationChip, { cite, state: { kind: 'lost', tip: '확인되지 않은 인용 · B\u00a0자료는 휴지통에 있습니다' } }));
    expect(out).toContain('data-cite="lost"');
    expect(out).toContain('data-tip="확인되지 않은 인용 · B\u00a0자료는 휴지통에 있습니다"');
    expect(renderToStaticMarkup(createElement(CitationChip, { cite, state: { kind: 'lost' } }))).toContain('찾을 수 없습니다');
  });
});
