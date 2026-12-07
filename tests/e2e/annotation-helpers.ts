import { randomUUID } from 'node:crypto';
import { expect, type ElectronApplication, type Page } from '@playwright/test';
import type { AnnotationOp, AnnotationRecord, AnnotationsApplied, CardRecord } from '../../packages/domain/src/annotations';
import type { Result } from '../../packages/domain/src/result';
import type { LearnTestHooks, SeedAnnotationsInput } from '../../apps/desktop/src/main/test-hooks';

type WithHooks = { __learnTest: LearnTestHooks };
export type AnnotationRow = AnnotationRecord & { operationId: string; deletedAt: string | null };
export type CardRow = CardRecord & { operationId: string; deletedAt: string | null };

/**
 * A hook that reads the library runs in main through the inspector, which can land it inside a query the window is running;
 * better-sqlite3 then refuses it ("busy executing a query") before it reads anything, and it is asked again, a few times.
 * (The same busy-retry helpers.ts keeps privately; the hooks here are objects in main and positional here, as textHold is.)
 */
async function whenFree<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (e) {
      if (attempt >= 5 || !/busy executing a query/.test(String(e))) throw e;
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
    }
  }
}

/** One annotations:apply from the page, as the reader's save sends it. A fresh operation id unless one is given (a resend). */
export function applyOps(page: Page, itemId: string, ops: AnnotationOp[], operationId: string = randomUUID()): Promise<Result<AnnotationsApplied>> {
  return page.evaluate((input) => window.learn.annotations.apply(input as Parameters<typeof window.learn.annotations.apply>[0]), { itemId, operationId, ops });
}

/** Every annotation row of the item, the deleted ones too, with its operation id and deletion time. */
export const annotationRows = (app: ElectronApplication, itemId: string): Promise<AnnotationRow[]> =>
  whenFree(() => app.evaluate((_e, arg) => (globalThis as unknown as WithHooks).__learnTest.annotations(arg), itemId));

/** The item's cards, the deleted ones too. */
export const cardRows = (app: ElectronApplication, itemId: string): Promise<CardRow[]> =>
  whenFree(() => app.evaluate((_e, arg) => (globalThis as unknown as WithHooks).__learnTest.cards(arg), itemId));

/** The text rows the body search reads, for the item's annotations. */
export const annotationTexts = (app: ElectronApplication, itemId: string) =>
  whenFree(() => app.evaluate((_e, arg) => (globalThis as unknown as WithHooks).__learnTest.annotationTexts(arg), itemId));

/** A frame's stored picture (sha256, size, byte count) or null. */
export const annotationImage = (app: ElectronApplication, id: string) =>
  whenFree(() => app.evaluate((_e, arg) => (globalThis as unknown as WithHooks).__learnTest.annotationImage(arg), id));

/** The next `n` saves fail as a full disk, a read-only library or another I/O error would make them (positional as holdReplies is). */
export const failAnnotationSaves = (app: ElectronApplication, n: number, code: 'DISK_FULL' | 'PERMISSION_DENIED' | 'INTERNAL') =>
  app.evaluate((_e, arg) => (globalThis as unknown as WithHooks).__learnTest.failAnnotationSaves(arg), { n, code });

/** Highlights, notes, strokes or memos written on the item's original revision, 500 to a transaction; the ids in the order made. */
export const seedAnnotations = (app: ElectronApplication, itemId: string, spec: Omit<SeedAnnotationsInput, 'itemId'>): Promise<{ ids: string[] }> =>
  whenFree(() => app.evaluate((_e, arg) => (globalThis as unknown as WithHooks).__learnTest.seedAnnotations(arg), { itemId, ...spec }));

/**
 * The save-state chip (spec 7.7) has finished: nothing says "저장하는 중" and nothing says "저장하지 못함" any more. (A tab that
 * never changed a note draws no chip, which is saved as well.)
 */
export async function waitSaved(page: Page): Promise<void> {
  await expect(page.getByText('저장하는 중')).toHaveCount(0);
  await expect(page.getByText('저장하지 못함')).toHaveCount(0);
}
