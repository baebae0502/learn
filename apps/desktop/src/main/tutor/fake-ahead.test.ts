import type { AgentId } from '@learn/domain';
import { describe, expect, it } from 'vitest';
import type { LiveAgent } from './agents/supervisor';
import { closeFakeAhead } from './fake-ahead';

/** The supervisor as the hook sees it: one process at most, starting (spawned, not ready), ready (idle or answering), or closing. */
function world() {
  let proc: { agent: AgentId; ready: boolean; streaming: boolean; closing: boolean } | null = null;
  const closed: AgentId[] = [];
  const supervisor = {
    current: () => (proc !== null && proc.ready && !proc.closing ? ({ agent: proc.agent, streaming: proc.streaming } as unknown as LiveAgent) : null),
    processes: () => ({ count: proc === null ? 0 : 1, max: 1, conversationIds: [] }),
    close: async () => {
      if (proc === null) return;
      closed.push(proc.agent);
      proc.closing = true;
      await Promise.resolve();
      proc = null;
    },
  };
  return {
    supervisor,
    closed,
    start(agent: AgentId) {
      proc = { agent, ready: false, streaming: false, closing: false };
    },
    ready(o: { answering?: boolean } = {}) {
      proc!.ready = true;
      proc!.streaming = o.answering === true;
    },
    closing() {
      proc!.closing = true;
    },
    gone() {
      proc = null;
    },
    get count() {
      return proc === null ? 0 : 1;
    },
  };
}

/** The hook's look again, as many times as `n`: each pause it takes resolves at once. */
const ticks = async (n: number) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const pause = () => new Promise<void>((r) => setTimeout(r, 0));
const failOnError = (e: unknown) => {
  throw e;
};

function settledFlag(p: Promise<void>): { readonly settled: boolean } {
  const s = { settled: false };
  void p.then(() => (s.settled = true));
  return s;
}

describe('closeFakeAhead (the tutorFakeScript hook)', () => {
  it('nothing runs: it ends at once and closes nothing', async () => {
    const w = world();
    await closeFakeAhead(w.supervisor, failOnError, pause);
    expect(w.closed).toEqual([]);
  });

  it('an idle fake is closed, and the hook ends once its group has gone', async () => {
    const w = world();
    w.start('fake');
    w.ready();
    await closeFakeAhead(w.supervisor, failOnError, pause);
    expect(w.closed).toEqual(['fake']);
    expect(w.count).toBe(0);
  });

  it('a fake still starting (the composer\'s focus warmed it) is waited for, then closed once it is ready: none is left with the old script', async () => {
    const w = world();
    w.start('fake');
    const done = settledFlag(closeFakeAhead(w.supervisor, failOnError, pause));
    await ticks(5);
    expect(done.settled, 'it waits while the fake starts').toBe(false);
    expect(w.closed).toEqual([]);
    w.ready();
    await ticks(5);
    expect(done.settled).toBe(true);
    expect(w.closed).toEqual(['fake']);
    expect(w.count).toBe(0);
  });

  it('a fake that starts for a question already sent is left to answer it', async () => {
    const w = world();
    w.start('fake');
    const done = settledFlag(closeFakeAhead(w.supervisor, failOnError, pause));
    await ticks(3);
    w.ready({ answering: true });
    await ticks(3);
    expect(done.settled).toBe(true);
    expect(w.closed).toEqual([]);
    expect(w.count).toBe(1);
  });

  it('a fake answering now is left to end its answer', async () => {
    const w = world();
    w.start('fake');
    w.ready({ answering: true });
    await closeFakeAhead(w.supervisor, failOnError, pause);
    expect(w.closed).toEqual([]);
  });

  it('another agent is never closed, idle or once its start is done', async () => {
    const w = world();
    w.start('claude');
    w.ready();
    await closeFakeAhead(w.supervisor, failOnError, pause);
    w.gone();
    w.start('claude');
    const done = settledFlag(closeFakeAhead(w.supervisor, failOnError, pause));
    await ticks(3);
    w.ready();
    await ticks(3);
    expect(done.settled).toBe(true);
    expect(w.closed).toEqual([]);
  });

  it('a process that is closing already is waited for until its group has gone, and not closed again', async () => {
    const w = world();
    w.start('fake');
    w.ready();
    w.closing();
    const done = settledFlag(closeFakeAhead(w.supervisor, failOnError, pause));
    await ticks(3);
    expect(done.settled).toBe(false);
    w.gone();
    await ticks(3);
    expect(done.settled).toBe(true);
    expect(w.closed).toEqual([]);
  });
});
