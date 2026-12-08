import { describe, expect, it } from 'vitest';
import { ApiError } from '../api';
import { openingRead, readerLost, trashedAfter } from './readerState';

describe('the reader and the trash (spec 4.6)', () => {
  it('a notice about its item: trashed shows the notice, restored keeps it until the item reads again, purged gives way', () => {
    expect(trashedAfter('no', { reason: 'trash', itemIds: ['x', 'me'] }, 'me')).toBe('yes');
    expect(trashedAfter('yes', { reason: 'restore', itemIds: ['me'] }, 'me')).toBe('back');
    expect(trashedAfter('no', { reason: 'restore', itemIds: ['me'] }, 'me')).toBe('no');
    expect(trashedAfter('yes', { reason: 'purge', itemIds: ['me'] }, 'me')).toBe('no');
    expect(trashedAfter('no', { reason: 'trash', itemIds: ['other'] }, 'me')).toBe('no');
    expect(trashedAfter('yes', { reason: 'metadata', itemIds: ['me'] }, 'me')).toBe('yes');
    expect(trashedAfter('no', { reason: 'trash' }, 'me')).toBe('no');
  });
  it('the reader gives way only when its item cannot be read at all or is gone; another failed re-read keeps it (spec 4.6)', () => {
    expect(readerLost({ isError: false, data: {}, error: null })).toBe(false);
    expect(readerLost({ isError: true, data: undefined, error: new ApiError('INTERNAL', 'x', false) })).toBe(true);
    expect(readerLost({ isError: true, data: {}, error: new ApiError('NOT_FOUND', 'x', false) })).toBe(true);
    expect(readerLost({ isError: true, data: {}, error: new ApiError('LIBRARY_UNAVAILABLE', 'x', false) })).toBe(false);
  });
  it('the read a tab opens with decides once it has an outcome: a second read started before the first one\'s NOT_FOUND was drawn is waited for, not taken as a found item', () => {
    const notFound = new ApiError('NOT_FOUND', 'x', false);
    // The results ViewerHost was drawn with on a relaunch onto a trashed item's tab (Mac run 46592408115, tabs.spec.ts:121; seen on Linux
    // too): its own read in flight; then the inspector's 정보 pane subscribed to the same query right after that read failed, and its read
    // put the query back to pending (TanStack Query v5 does so for a query with no data) before the tab drew the failure.
    expect(openingRead({ isFetchedAfterMount: false, isPending: true, isError: false, error: null })).toBe('wait');
    expect(openingRead({ isFetchedAfterMount: true, isPending: true, isError: false, error: null })).toBe('wait');
    expect(openingRead({ isFetchedAfterMount: true, isPending: false, isError: true, error: notFound })).toBe('notFound');
    // Settled reads decide at once: a found item (read again in the background too: it has data, so it is not pending), another failure.
    expect(openingRead({ isFetchedAfterMount: true, isPending: false, isError: false, error: null })).toBe('read');
    expect(openingRead({ isFetchedAfterMount: true, isPending: false, isError: true, error: new ApiError('INTERNAL', 'x', false) })).toBe('read');
  });
});
