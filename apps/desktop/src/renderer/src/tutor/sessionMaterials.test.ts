import { describe, expect, it } from 'vitest';
import type { SessionMaterial, SessionThread } from '@learn/domain';
import { item } from '../organize/testing';
import { materialChips, pickerList, pickerSession } from './sessionMaterials';

const mat = (key: SessionMaterial['key'], itemId: string | null, state: SessionMaterial['state'], o: Partial<SessionMaterial> = {}): SessionMaterial => ({
  key, itemId, title: `제목 ${key}`, type: 'pdf', revisionId: itemId === null ? null : `r-${itemId}`, state, home: key === 'A', addedAt: '2026-11-12T00:00:00.000Z', ...o,
});
const thread = (materials: SessionMaterial[]) => ({ materials }) as unknown as SessionThread;
const here = item('home', { title: '이 탭의 자료', revisionId: 'r-home' });
const lib = [here, item('b', { title: '둘째 자료', type: 'video' }), item('c', { title: '셋째 자료' }), item('d', { title: '넷째 자료' }), item('e', { title: '다섯째 자료' }), item('f', { title: '여섯째 자료' })];

describe('pickerSession: what a session has, for the picker (spec 5.1, 5.2)', () => {
  it('a new empty session has its tab\'s item as the home material A, and the pending ones besides', () => {
    const s = pickerSession(null, here, ['b']);
    expect(s.active).toEqual([expect.objectContaining({ key: 'A', itemId: 'home', revisionId: 'r-home', state: 'active', home: true })]);
    expect(s.pending).toEqual(['b']);
    expect(s.count).toBe(2);
  });
  it('a stored session has its own materials; the removed and purged ones are not counted, a trashed one is', () => {
    const s = pickerSession(thread([mat('A', 'home', 'active'), mat('B', 'b', 'removed'), mat('C', 'c', 'trashed'), mat('D', 'd', 'active'), mat('E', null, 'purged')]), here, []);
    expect(s.count).toBe(3);
    expect(s.pending).toEqual([]);
    expect(s.used).toBe(5);
  });
});

describe('pickerList: the rows and the one line that stands for them (spec 5.1)', () => {
  it('lists rows with no line when the session has room (positive control for the lines below)', () => {
    const l = pickerList(lib, '', pickerSession(null, here, []));
    expect(l.note).toBeNull();
    expect(l.rows.map((r) => [r.item.id, r.state])).toContainEqual(['home', 'inSession']);
    expect(l.rows.find((r) => r.item.id === 'b')?.state).toBe('ok');
  });
  it('says the session is full at five active materials, pending ones counted, instead of the rows', () => {
    expect(pickerList(lib, '', pickerSession(null, here, ['b', 'c', 'd'])).note).toBeNull();
    const full = pickerList(lib, '', pickerSession(null, here, ['b', 'c', 'd', 'e']));
    expect(full.note).toBe('full');
    expect(full.rows).toEqual([]);
    const stored = pickerList(lib, '', pickerSession(thread([mat('A', 'home', 'active'), mat('B', 'b', 'active'), mat('C', 'c', 'active'), mat('D', 'd', 'active'), mat('E', 'e', 'active')]), here, []));
    expect(stored.note).toBe('full');
  });
  it('a trashed material still takes its slot (a restore brings it back); a removed or purged one does not (one rule with main)', () => {
    const five = (e: 'trashed' | 'purged' | 'removed') => thread([mat('A', 'home', 'active'), mat('B', 'b', 'active'), mat('C', 'c', 'active'), mat('D', 'd', 'active'), mat('E', 'e', e)]);
    expect(pickerList(lib, '', pickerSession(five('trashed'), here, [])).note).toBe('full');
    expect(pickerList(lib, '', pickerSession(five('purged'), here, [])).note).toBeNull();
    expect(pickerList(lib, '', pickerSession(five('removed'), here, [])).note).toBeNull();
  });
  it('says no key is left at 26 keys used, unless the row is a removed material that comes back under its own key', () => {
    const used = (['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'] as const).map((k) => (k === 'A' ? mat('A', 'home', 'active') : k === 'B' ? mat('B', 'b', 'removed') : mat(k, null, 'purged')));
    const s = pickerSession(thread(used), here, []);
    const l = pickerList(lib, '', s);
    expect(l.rows.map((r) => r.item.id), 'only the removed material can still be added').toEqual(['b']);
    expect(l.note).toBeNull();
    expect(pickerList(lib, '둘째', pickerSession(thread(used.map((m) => (m.key === 'B' ? mat('B', null, 'purged') : m))), here, [])).note).toBe('keysUsed');
  });
  it('says nothing matches when no row does', () => {
    expect(pickerList(lib, '없는 낱말', pickerSession(null, here, [])).note).toBe('none');
  });
});

describe('materialChips: the materials row (spec 5.4)', () => {
  it('a session with one material draws no row', () => {
    expect(materialChips(null, here, [], lib).row).toBe(false);
    expect(materialChips(thread([mat('A', 'home', 'active')]), here, [], lib).row).toBe(false);
  });
  it('a new session with pending materials: the tab\'s own as A, the pending as B, C … (pending ones can be taken off)', () => {
    const c = materialChips(null, here, ['b', 'c'], lib);
    expect(c.row).toBe(true);
    expect(c.chips.map((x) => [x.key, x.itemId, x.state, x.home])).toEqual([['A', 'home', 'active', true], ['B', 'b', 'pending', false], ['C', 'c', 'pending', false]]);
    expect(c.chips[1]).toMatchObject({ title: '둘째 자료', type: 'video' });
  });
  it('a stored session: active, trashed and deleted ones in key order, the removed one not drawn; two make a row', () => {
    const c = materialChips(thread([mat('A', 'home', 'active'), mat('B', 'b', 'removed'), mat('C', 'c', 'trashed'), mat('D', null, 'purged', { title: '지운 자료' })]), here, [], lib);
    expect(c.row).toBe(true);
    expect(c.chips.map((x) => [x.key, x.state])).toEqual([['A', 'active'], ['C', 'trashed'], ['D', 'purged']]);
    expect(c.chips[2]).toMatchObject({ itemId: null, title: '지운 자료' });
  });
  it('a stored session whose only other material was removed has no row', () => {
    expect(materialChips(thread([mat('A', 'home', 'active'), mat('B', 'b', 'removed')]), here, [], lib).row).toBe(false);
  });
});
