import { describe, expect, it } from 'vitest';
import { check } from './testkit';
import { foldSaid, foldedNext } from './cardFolds';

describe('a check question\'s fold in a list (the 필기 pane and the 시간 메모 pane share it)', () => {
  it('opens and closes one id, keeping the others and the set it was given', () => {
    const before: ReadonlySet<string> = new Set(['a']);
    expect([...foldedNext(before, 'b', true)].sort()).toEqual(['a', 'b']);
    expect([...foldedNext(before, 'a', false)]).toEqual([]);
    expect([...foldedNext(before, 'a', true)]).toEqual(['a']);
    expect([...before]).toEqual(['a']);
  });
  it('says what the fold did through the reader\'s polite region: the answer opened, or the action back once closed; nothing for a card not there', () => {
    const card = check({ answer: '인지질' });
    expect(foldSaid(card, true)).toBe('정답 · 인지질');
    expect(foldSaid(card, false)).toBe('정답 보기');
    expect(foldSaid(undefined, true)).toBeNull();
  });
});
