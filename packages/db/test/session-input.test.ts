import { describe, expect, it } from 'vitest';
import { LearnError } from '@learn/domain';
import { ConversationsRepository } from '../src/conversations-repository';
import { BAD_SESSION_REQUEST, OWN_REVISION, idSchema, parse, refuse, timeSchema } from '../src/session-input';
import { freshDb } from './fixtures';

const refused = (run: () => unknown): { code: string; message: string } | null => {
  try {
    run();
    return null;
  } catch (e) {
    return e instanceof LearnError ? { code: e.code, message: e.message } : { code: 'THROWN', message: String(e) };
  }
};

describe('the tutor repositories\' own input checks, from one leaf module (final review M7)', () => {
  it('reads an id and a time and refuses in the session\'s words, or in the words given', () => {
    expect(parse(idSchema, 'abc')).toBe('abc');
    expect(refused(() => parse(idSchema, ''))).toEqual({ code: 'VALIDATION_FAILED', message: BAD_SESSION_REQUEST });
    expect(refused(() => parse(timeSchema, 'x'.repeat(65)))).toEqual({ code: 'VALIDATION_FAILED', message: BAD_SESSION_REQUEST });
    expect(refused(() => refuse())).toEqual({ code: 'VALIDATION_FAILED', message: '세션 요청이 올바르지 않습니다.' });
    expect(refused(() => refuse('다른 곳에서 바뀐 제안입니다.'))).toEqual({ code: 'VALIDATION_FAILED', message: '다른 곳에서 바뀐 제안입니다.' });
    expect(OWN_REVISION).toMatch(/^SELECT EXISTS/);
  });

  it('the conversations repository and the proposals it stores refuse a bad id alike', () => {
    const repo = new ConversationsRepository(freshDb());
    const words = { code: 'VALIDATION_FAILED', message: BAD_SESSION_REQUEST };
    expect(refused(() => repo.retryTurn('', 'fake', '2026-12-13T00:00:00.000Z'))).toEqual(words);
    expect(refused(() => repo.decideProposal({ messageId: '', ordinal: 0, action: 'accept' }, { color: 1, newId: () => 'n', now: '2026-12-13T00:00:00.000Z' }))).toEqual(words);
  });
});
