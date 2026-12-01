import { describe, expect, it, vi } from 'vitest';

vi.mock('../api', async (original) => ({ ...(await original<typeof import('../api')>()), api: () => ({ translation: { cancel: async () => ({ ok: true, data: undefined }) } }) }));

const { watchSelections } = await import('./watchSelections');
const { basketKeyOf, basketStore } = await import('./basketStore');
const { createReaderScope } = await import('../viewers/readerScope');
const { queryClient } = await import('../data/query-client');
const { keys } = await import('../data/queries');

const REV = '3f0d9a0e-6b1e-4c1e-8f6a-1d2f9b7c5e11';
/** A range is only passed through here: any object stands for one. */
const range = (name: string) => ({ name }) as unknown as Range;
/** A passage of page `page` over the characters start–end, as attachableSelection makes one. */
const passage = (text: string, start = 0, end = 10, page = 0) =>
  ({
    anchor: { kind: 'pdf', revisionId: REV, precision: 'span', pageIndex: page, quads: [], coordinateSpace: 'pdf-user-space', text: { quote: { exact: text, prefix: '', suffix: '' }, position: { start, end } } },
    text, pageIndex: page, multipage: false, long: false, margin: null,
  }) as never;
const drain = () => new Promise<void>((r) => setTimeout(r, 0));

let tabs = 0;
/** A tab with a document open, and the passage maker answering when the test says. */
function rig() {
  const scope = createReaderScope(`item-${(tabs += 1)}`);
  scope.reader.getState().setHandle({ document: () => ({}), viewer: () => ({}) } as never);
  const made: Array<{ range: Range; answer(a: unknown): void }> = [];
  const make = vi.fn((o: { range: Range }) => new Promise((answer) => made.push({ range: o.range, answer }))) as never;
  const stop = watchSelections(scope, REV, make);
  const key = basketKeyOf(null, scope.id);
  return { scope, made, stop, key, basket: () => (basketStore.getState().baskets[key] ?? []).map((p) => (p.kind === 'text' ? p.sel.text : p.kind)) };
}

describe('the selections that join the basket of the next question (spec 3.2, 3.3)', () => {
  it('a new selection is added after the one before; when several are being made the latest wins; a selection that goes leaves the basket as it is', async () => {
    const r = rig();
    r.scope.selection.setState({ range: range('a') });
    r.scope.selection.setState({ range: range('b') });
    expect(r.made.map((m) => (m.range as unknown as { name: string }).name)).toEqual(['a', 'b']);
    r.made[1]!.answer(passage('b', 0, 10, 1));
    await drain();
    r.made[0]!.answer(passage('a', 0, 10, 0));
    await drain();
    expect(r.basket()).toEqual(['b']);
    r.scope.selection.setState({ range: range('c') });
    r.made[2]!.answer(passage('c', 0, 10, 2));
    await drain();
    expect(r.basket()).toEqual(['b', 'c']);
    r.scope.selection.setState({ range: null });
    expect(r.made).toHaveLength(3);
    expect(r.basket()).toEqual(['b', 'c']);
    r.stop();
  });

  it('a selection dragged longer is the last passage grown, in place; the same one again is nothing; another page is another passage', async () => {
    const r = rig();
    const take = async (n: number, p: unknown) => {
      r.scope.selection.setState({ range: range(`s${n}`) });
      r.made[n]!.answer(p);
      await drain();
    };
    await take(0, passage('가', 0, 10, 1));
    const first = basketStore.getState().baskets[r.key]![0]!.id;
    await take(1, passage('가나', 0, 20, 1));
    expect(r.basket()).toEqual(['가나']);
    expect(basketStore.getState().baskets[r.key]![0]!.id).toBe(first);
    await take(2, passage('가나', 0, 20, 1));
    expect(r.basket()).toEqual(['가나']);
    await take(3, passage('다', 0, 10, 2));
    expect(r.basket()).toEqual(['가나', '다']);
    r.stop();
  });

  it('the ninth passage is not added and says why, for the composer\'s one line; the eighth is (the positive control)', async () => {
    const r = rig();
    for (let n = 0; n < 8; n += 1) {
      r.scope.selection.setState({ range: range(`s${n}`) });
      r.made[n]!.answer(passage(`p${n}`, 0, 10, n));
      await drain();
    }
    expect(r.basket()).toHaveLength(8);
    expect(r.scope.tutor.getState().refused).toBeNull();
    r.scope.selection.setState({ range: range('s8') });
    r.made[8]!.answer(passage('p8', 0, 10, 8));
    await drain();
    expect(r.basket()).toHaveLength(8);
    expect(r.scope.tutor.getState().refused).toMatchObject({ why: 'full' });
    r.stop();
  });

  it('while the question waits for another answer a selection is not taken, then or afterwards: the reader selects again', async () => {
    const r = rig();
    r.scope.selection.setState({ range: range('a') });
    r.made[0]!.answer(passage('a'));
    await drain();
    r.scope.tutor.getState().setWaiting({ text: 'q', busyWith: { conversationId: 'c', messageId: 'm' } });
    r.scope.selection.setState({ range: range('held') });
    expect(r.made).toHaveLength(1);
    r.scope.tutor.getState().setWaiting(null);
    await drain();
    expect(r.basket()).toEqual(['a']);
    // One begun before the wait and ready during it is dropped too.
    r.scope.selection.setState({ range: range('c') });
    r.scope.tutor.getState().setWaiting({ text: 'q', busyWith: { conversationId: 'c', messageId: 'm' } });
    r.made[1]!.answer(passage('c', 0, 10, 3));
    await drain();
    expect(r.basket()).toEqual(['a']);
    r.stop();
  });

  it('a tab whose material is not an active one of the session it shows adds nothing; one that is, does (the positive control)', async () => {
    const r = rig();
    const conversationId = '8a6e1c52-2f3b-4d0e-9a41-7b5c3e2d1f00';
    r.scope.tutor.getState().setConversation(conversationId);
    const key = basketKeyOf(conversationId, r.scope.id);
    const thread = (state: string) => ({ session: {}, item: {}, messages: [], materials: [{ key: 'A', itemId: r.scope.id, state }] });
    queryClient.setQueryData(keys.sessionThread(conversationId), thread('active'));
    r.scope.selection.setState({ range: range('in') });
    r.made[0]!.answer(passage('in'));
    await drain();
    expect(basketStore.getState().baskets[key]).toHaveLength(1);
    queryClient.setQueryData(keys.sessionThread(conversationId), thread('removed'));
    r.scope.selection.setState({ range: range('out') });
    expect(r.made, 'nothing is even made').toHaveLength(1);
    r.stop();
    r.scope.tutor.getState().setConversation(null);
  });

  it('takes nothing once stopped, and nothing a selection that is not a passage', async () => {
    const r = rig();
    r.scope.selection.setState({ range: range('a') });
    r.made[0]!.answer(null);
    await drain();
    expect(r.basket()).toEqual([]);
    r.scope.selection.setState({ range: range('b') });
    r.stop();
    r.made[1]!.answer(passage('b'));
    await drain();
    expect(r.basket()).toEqual([]);
  });
});
