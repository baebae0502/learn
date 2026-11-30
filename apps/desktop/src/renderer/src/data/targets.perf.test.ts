import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import type { LibraryItem } from '@learn/domain';
import { freshTargets } from './targets';
const ID = '7d3f3c3e-8a51-4f7e-9d7c-2b1f0f6f8f10';

const OTHER = '3c2d1e0f-9a8b-4c7d-8e6f-5a4b3c2d1e0f';

const item = (id: string, availability: 'available' | 'missing') => ({ id, storageMode: 'linked', availability }) as LibraryItem;

describe('freshTargets (command availability from the freshest fact)', () => {
  it('looks many ids up in one index of the list (a ⌘A selection), in the order asked', () => {
    const client = new QueryClient();
    const list = Array.from({ length: 10_000 }, (_, i) => item(`item-${String(i).padStart(30, '0')}`, i % 3 === 0 ? 'missing' : 'available'));
    const ids = list.map((i) => i.id).reverse();
    const t0 = performance.now();
    const targets = freshTargets(client, list, ids);
    const ms = performance.now() - t0;
    expect(targets.map((t) => t.id)).toEqual(ids);
    expect(ms).toBeLessThan(150); // a per-id scan of the list took about a second here
  });
});
