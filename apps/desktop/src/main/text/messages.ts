import { OUTLINE_ENTRY_LIMITS, PARAGRAPH_LIMITS, TEXT_LIMITS } from '@learn/domain';
import { z } from 'zod';

export interface ExtractLimits {
  maxPages: number;
  maxPageChars: number;
  maxDocChars: number;
  maxFileBytes: number;
}
export interface ExtractRequest {
  type: 'extract';
  jobId: string;
  file: string;
  startPage: number;
  limits: ExtractLimits;
  assetsDir: string;
}

export interface OutlineEntry { title: string; depth: number; pageIndex: number | null }

export type WorkerMessage =
  | { type: 'opened'; jobId: string; pages: number }
  | { type: 'outline'; jobId: string; total: number; entries: OutlineEntry[] }
  | { type: 'pages'; jobId: string; from: number; texts: string[]; paras: Array<Array<[number, number]>> }
  | { type: 'done'; jobId: string; pages: number; truncated: boolean }
  | { type: 'failed'; jobId: string; reason: 'locked' | 'damaged' | 'too-large' };

const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
/** A document's page count as the store keeps it (extracted_docs.page_count): a larger one is a worker that is wrong. */
const pageCount = z.number().int().min(0).max(1_000_000);

/** The five messages a worker may send (spec 5.2, 7.3); anything else, or any extra key, is refused. */
export const workerMessage: z.ZodType<WorkerMessage> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('opened'), jobId: z.uuid(), pages: pageCount }).strict(),
  z
    .object({
      type: z.literal('outline'),
      jobId: z.uuid(),
      total: count,
      entries: z
        .array(
          z
            .object({
              title: z.string().max(OUTLINE_ENTRY_LIMITS.title),
              depth: z.number().int().min(0).max(OUTLINE_ENTRY_LIMITS.depth),
              pageIndex: count.nullable(),
            })
            .strict(),
        )
        .max(OUTLINE_ENTRY_LIMITS.entries),
    })
    .strict(),
  z
    .object({
      type: z.literal('pages'),
      jobId: z.uuid(),
      from: count,
      texts: z.array(z.string().max(TEXT_LIMITS.maxPageChars)).min(1).max(TEXT_LIMITS.batchPages),
      paras: z.array(z.array(z.tuple([count, count])).max(PARAGRAPH_LIMITS.perPage)).max(TEXT_LIMITS.batchPages),
    })
    .strict(),
  z.object({ type: z.literal('done'), jobId: z.uuid(), pages: count, truncated: z.boolean() }).strict(),
  z.object({ type: z.literal('failed'), jobId: z.uuid(), reason: z.enum(['locked', 'damaged', 'too-large']) }).strict(),
]);

/** One range list per page text; each range inside its text, no longer than a paragraph may be, none before the end of the last. */
function parasFit(texts: readonly string[], paras: ReadonlyArray<ReadonlyArray<readonly [number, number]>>): boolean {
  if (paras.length !== texts.length) return false;
  return paras.every((ranges, k) => {
    let end = 0;
    return ranges.every(([from, to]) => {
      const ok = from >= end && from < to && to <= texts[k]!.length && to - from <= PARAGRAPH_LIMITS.chars;
      end = to;
      return ok;
    });
  });
}

/** The message if it is well formed and comes where this job expects it, else null (the caller kills the worker). */
export function checkWorkerMessage(raw: unknown, at: { jobId: string; nextPage: number; pages: number | null; outlined: boolean }): WorkerMessage | null {
  const parsed = workerMessage.safeParse(raw);
  if (!parsed.success) return null;
  const m = parsed.data;
  if (m.jobId !== at.jobId) return null;
  switch (m.type) {
    case 'opened':
      return at.pages === null ? m : null;
    case 'outline':
      if (at.pages === null || at.outlined) return null;
      return m.entries.every((e) => e.pageIndex === null || e.pageIndex < at.pages!) ? m : null;
    case 'pages': {
      if (at.pages === null || !at.outlined || m.from !== at.nextPage || m.from + m.texts.length > at.pages) return null;
      if (!parasFit(m.texts, m.paras)) return null;
      const chars = m.texts.reduce((sum, t) => sum + t.length, 0);
      return chars <= TEXT_LIMITS.batchChars + TEXT_LIMITS.maxPageChars ? m : null;
    }
    case 'done':
      return at.pages !== null && at.outlined && m.pages <= at.pages ? m : null;
    case 'failed':
      return m;
  }
}
