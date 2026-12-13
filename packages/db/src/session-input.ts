import { z } from 'zod';
import { LearnError } from '@learn/domain';

/**
 * The tutor repositories' own checks of what they are asked (conversations-repository, proposals): one place, so the two read a request alike
 * and refuse it in the same words. A leaf module — neither repository imports the other for these.
 */
export const BAD_SESSION_REQUEST = '세션 요청이 올바르지 않습니다.';
export const idSchema = z.string().min(1).max(64);
export const timeSchema = z.string().min(1).max(64);

/** The value as `schema` reads it, or VALIDATION_FAILED in the session's words. */
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new LearnError('VALIDATION_FAILED', BAD_SESSION_REQUEST);
  return r.data;
}
/** VALIDATION_FAILED with `message` (the session's words when none is given). */
export const refuse = (message = BAD_SESSION_REQUEST): never => { throw new LearnError('VALIDATION_FAILED', message); };

/** The revision is one of this item's own: a source or an anchor never reaches across materials. */
export const OWN_REVISION = `SELECT EXISTS (SELECT 1 FROM item_assets ia JOIN source_revisions r ON r.asset_id = ia.asset_id WHERE ia.item_id = ? AND ia.role = 'original' AND r.id = ?)`;
