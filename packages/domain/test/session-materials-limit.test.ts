import { describe, expect, it } from 'vitest';
import { countedMaterials, countsTowardLimit, materialState } from '../src';

describe('the session five: active and trashed count, removed and purged do not', () => {
  it('counts by state', () => {
    expect((['active', 'trashed', 'removed', 'purged'] as const).map(countsTowardLimit)).toEqual([true, true, false, false]);
    expect(countedMaterials([{ state: 'active' as const }, { state: 'purged' as const }, { state: 'trashed' as const }, { state: 'removed' as const }])).toHaveLength(2);
  });
  it('reads a stored row as its state', () => {
    expect(materialState({ removedAt: 't', itemId: null, itemDeletedAt: null })).toBe('removed');
    expect(materialState({ removedAt: null, itemId: null, itemDeletedAt: null })).toBe('purged');
    expect(materialState({ removedAt: null, itemId: 'x', itemDeletedAt: 't' })).toBe('trashed');
    expect(materialState({ removedAt: null, itemId: 'x', itemDeletedAt: null })).toBe('active');
  });
});
