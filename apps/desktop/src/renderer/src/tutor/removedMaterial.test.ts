import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionMaterial } from '@learn/domain';

let reply: { ok: true; data: { materials: SessionMaterial[] } } | { ok: false; code: string };
const get = vi.fn(async () => reply);
vi.mock('../api', async (original) => ({ ...(await original<typeof import('../api')>()), api: () => ({ sessions: { get } }) }));

const { leaveRemovedMaterialTabs } = await import('./removedMaterial');
const { readerScopes } = await import('../viewers/readerScope');

const HOME = '1a1a1a1a-1e2f-4a3b-8c4d-5e6f708192a3';
const B = '2b2b2b2b-1e2f-4a3b-8c4d-5e6f708192a3';
const C = '3c3c3c3c-1e2f-4a3b-8c4d-5e6f708192a3';
const CONV = '9f9f9f9f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
const mat = (key: SessionMaterial['key'], itemId: string | null, state: SessionMaterial['state']): SessionMaterial => ({ key, itemId, title: key, type: 'pdf', revisionId: `r-${key}`, state, home: key === 'A', addedAt: '2026-11-12T00:00:00.000Z' });
const shown = (id: string) => readerScopes.get(id).tutor.getState().conversationId;

beforeEach(() => {
  get.mockClear();
  for (const id of [HOME, B, C]) readerScopes.get(id).tutor.getState().setConversation(CONV);
});

describe('the tab of a material taken out of a session (spec 5.3)', () => {
  it('goes to a new empty session, while the tabs of the materials still in it keep the session', async () => {
    reply = { ok: true, data: { materials: [mat('A', HOME, 'active'), mat('B', B, 'removed'), mat('C', C, 'active')] } };
    await leaveRemovedMaterialTabs(CONV);
    expect(get).toHaveBeenCalledWith({ conversationId: CONV });
    expect([shown(HOME), shown(C)], 'the tabs of materials still in the session').toEqual([CONV, CONV]);
    expect(shown(B)).toBeNull();
  });
  it('sends every tab whose material is removed to a new empty session, not only the first (the tabs share one scope per material, so two removed materials show it)', async () => {
    reply = { ok: true, data: { materials: [mat('A', HOME, 'active'), mat('B', B, 'removed'), mat('C', C, 'removed')] } };
    await leaveRemovedMaterialTabs(CONV);
    expect([shown(B), shown(C)]).toEqual([null, null]);
    expect(shown(HOME), 'positive control: the home tab stays').toBe(CONV);
  });
  it('leaves a tab that shows another session alone', async () => {
    readerScopes.get(B).tutor.getState().setConversation('another');
    reply = { ok: true, data: { materials: [mat('A', HOME, 'active'), mat('B', B, 'removed')] } };
    await leaveRemovedMaterialTabs(CONV);
    expect(shown(B)).toBe('another');
  });
  it('leaves the tab of a material that is only in the trash or deleted: it is still the session\'s', async () => {
    reply = { ok: true, data: { materials: [mat('A', HOME, 'active'), mat('B', B, 'trashed'), mat('C', null, 'purged')] } };
    await leaveRemovedMaterialTabs(CONV);
    expect([shown(HOME), shown(B), shown(C)]).toEqual([CONV, CONV, CONV]);
  });
  it('does nothing when no open tab shows the session (no read), or the read fails', async () => {
    reply = { ok: false, code: 'NOT_FOUND' };
    await leaveRemovedMaterialTabs('nobody-shows-this');
    expect(get).not.toHaveBeenCalled();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await leaveRemovedMaterialTabs(CONV);
    expect([shown(HOME), shown(B), shown(C)]).toEqual([CONV, CONV, CONV]);
    get.mockRejectedValueOnce(new Error('x'));
    await leaveRemovedMaterialTabs(CONV);
    expect(shown(B)).toBe(CONV);
    warn.mockRestore();
  });
});
