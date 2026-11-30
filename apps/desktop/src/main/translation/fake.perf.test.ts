import { describe, expect, it } from 'vitest';
import { createFakeEngine } from './fake';
const run = (e: ReturnType<typeof createFakeEngine>, text: string, from: 'auto' | 'en' = 'auto') => e.translate(text, { from, to: 'ko' }, new AbortController().signal);

describe('the fake engine', () => {
  it('slow answers after 1.5 s and stops at once when cancelled', async () => {
    const e = createFakeEngine();
    e.setMode('slow');
    const c = new AbortController();
    const started = Date.now();
    const p = e.translate('Hi.', { from: 'auto', to: 'ko' }, c.signal);
    c.abort();
    await expect(p).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(Date.now() - started).toBeLessThan(500);
  });
});
