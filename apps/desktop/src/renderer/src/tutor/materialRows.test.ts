import { describe, expect, it } from 'vitest';
import type { SessionMaterial } from '@learn/domain';
import { item } from '../organize/testing';
import { materialRows } from './materialRows';

const none = { active: [], pending: [] };
const home = (itemId: string, revisionId: string): SessionMaterial => ({ key: 'A', itemId, title: itemId, type: 'pdf', revisionId, state: 'active', home: true, addedAt: '2026-10-01T00:00:00.000Z' });
const ids = (rows: ReturnType<typeof materialRows>) => rows.map((r) => r.item.id);

describe('materialRows (spec 5.1 L15)', () => {
  it('lists pdf, video and audio, not pictures', () => {
    const rows = materialRows([item('p', { title: '세포 PDF' }), item('v', { type: 'video', title: '세포 강의' }), item('a', { type: 'audio', title: '세포 녹음' }), item('i', { type: 'image', title: '세포 그림' })], '세포', none);
    expect(ids(rows).sort()).toEqual(['a', 'p', 'v']);
    expect(ids(materialRows([item('i', { type: 'image', title: '세포 그림' })], '', none))).toEqual([]);
  });
  it('matches a Korean query as a letter match, with its place, and drops what does not match', () => {
    const rows = materialRows([item('x', { title: '세포 생물학' }), item('y', { title: '물리학' })], '세포', none);
    expect(ids(rows)).toEqual(['x']);
    expect(rows[0]!.match).toMatchObject({ start: 0, end: 2 });
  });
  it('matches initials, and ranks as the palette does: a letter match before an initials match, an earlier offset first, then the tie rule', () => {
    const items = [
      item('ini', { title: '세포 이야기' }),
      item('lateLetters', { title: '기초 신호 전달' }),
      item('early', { title: '신호 처리' }),
      item('tieOld', { title: '신호 A', openedAt: '2026-10-02T00:00:00.000Z' }),
      item('tieNew', { title: '신호 B', openedAt: '2026-10-05T00:00:00.000Z' }),
    ];
    expect(ids(materialRows(items, 'ㅅㅎ', none))).toEqual(['tieNew', 'tieOld', 'early', 'lateLetters']);
    expect(materialRows(items, 'ㅅㅎ', none)[0]!.match?.kind).toBe('initials');
    // An exact title letters match outranks the initials of another title.
    expect(ids(materialRows([item('in', { title: '신호' }), item('lt', { title: '시험 한글' })], '신호', none))).toEqual(['in']);
    expect(ids(materialRows([item('init', { title: '시험 한글' }), item('lett', { title: '신호 한글' })], 'ㅅㅎ', none))[0]).toBe('init');
  });
  it('lists the eight last opened for an empty query, those never opened last, by the tie rule', () => {
    const items = Array.from({ length: 10 }, (_, n) => item(`i${n}`, { title: `자료 ${n}`, openedAt: n < 9 ? `2026-10-0${1 + (n % 9)}T00:00:00.000Z` : null }));
    const rows = materialRows(items, '', none);
    expect(rows).toHaveLength(8);
    expect(ids(rows)).toEqual(['i8', 'i7', 'i6', 'i5', 'i4', 'i3', 'i2', 'i1']);
    expect(rows.every((r) => r.match === null)).toBe(true);
    expect(materialRows(items, '  ', none)).toHaveLength(8);
  });
  it('keeps the rows a session cannot take, each with its reason', () => {
    const items = [
      item('a', { title: '집 자료', revisionId: 'r-a' }),
      item('same', { title: '집 자료 사본', revisionId: 'r-a' }),
      item('gone', { title: '집 없는 자료', availability: 'missing' }),
      item('pend', { title: '집 대기', revisionId: 'r-pend' }),
      item('pendCopy', { title: '집 대기 사본', revisionId: 'r-pend' }),
      item('free', { title: '집 새 자료' }),
    ];
    const rows = materialRows(items, '집', { active: [home('a', 'r-a')], pending: ['pend'] });
    const state = Object.fromEntries(rows.map((r) => [r.item.id, r.state]));
    expect(state).toEqual({ a: 'inSession', same: 'sameFile', gone: 'missing', pend: 'inSession', pendCopy: 'sameFile', free: 'ok' });
  });
  it('does not count a removed material of the session as in it', () => {
    const removed: SessionMaterial = { ...home('a', 'r-a'), key: 'B', home: false, state: 'removed' };
    expect(materialRows([item('a', { revisionId: 'r-a' })], '', { active: [removed], pending: [] })[0]!.state).toBe('ok');
  });
  it('a trashed material still holds its file: its twin is the same file, as main counts it', () => {
    const trashed: SessionMaterial = { ...home('a', 'r-a'), key: 'B', home: false, state: 'trashed' };
    expect(materialRows([item('twin', { revisionId: 'r-a' })], '', { active: [trashed], pending: [] })[0]!.state).toBe('sameFile');
  });
});
