import { describe, expect, it } from 'vitest';
import { pageLine } from './fake-agent';

describe('the fake agent\'s line for a page it read (search\'s second hit)', () => {
  it('quotes the first sentence of a page read for the first time, cited as the hit', () => {
    expect(pageLine({ page: 3, pageCite: '[B 3쪽]', first: '첫 문장' }, '[B 3쪽 ¶2]')).toBe('3쪽의 첫 문장은 “첫 문장”입니다 [B 3쪽 ¶2].');
  });
  it('says a page read before was read before, with no cite inside quotes', () => {
    const line = pageLine({ page: 3, pageCite: '[B 3쪽]', first: null }, null);
    expect(line).toBe('3쪽은 앞서 읽은 쪽입니다 [B 3쪽].');
    expect(line).not.toContain('“');
  });
});
