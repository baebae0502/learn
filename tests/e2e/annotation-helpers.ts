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

/**
 * What a relaunch or a restore must bring back, for the item's live annotations (not the deleted ones): id, kind, colour, version, anchor and body, in id
 * order. The operation id and the times are left out: they are the library's own bookkeeping.
 */
export async function annotationSnapshot(app: ElectronApplication, itemId: string) {
  return (await annotationRows(app, itemId))
    .filter((r) => r.deletedAt === null)
    .map((r) => ({ id: r.id, type: r.type, color: r.color, version: r.version, anchor: r.anchor, body: r.body }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** The item's cards, the deleted ones too. */
export const cardRows = (app: ElectronApplication, itemId: string): Promise<CardRow[]> =>
  whenFree(() => app.evaluate((_e, arg) => (globalThis as unknown as WithHooks).__learnTest.cards(arg), itemId));

/** The text rows the body search reads, for the item's annotations. */
export const annotationTexts = (app: ElectronApplication, itemId: string) =>
  whenFree(() => app.evaluate((_e, arg) => (globalThis as unknown as WithHooks).__learnTest.annotationTexts(arg), itemId));

/** A frame's stored picture (sha256, size, byte count) or null. */
export const annotationImage = (app: ElectronApplication, id: string) =>
  whenFree(() => app.evaluate((_e, arg) => (globalThis as unknown as WithHooks).__learnTest.annotationImage(arg), id));

/**
 * The next `n` saves fail as a full disk, a read-only library or another I/O error would make them (positional as holdReplies is). The failure
 * comes first in apply, before any check, so a batch the checks would refuse uses one up as well.
 */
export const failAnnotationSaves = (app: ElectronApplication, n: number, code: 'DISK_FULL' | 'PERMISSION_DENIED' | 'INTERNAL') =>
  app.evaluate((_e, arg) => (globalThis as unknown as WithHooks).__learnTest.failAnnotationSaves(arg), { n, code });

/** Highlights, notes, strokes or memos written on the item's original revision, 500 to a transaction; the ids in the order made. */
export const seedAnnotations = (app: ElectronApplication, itemId: string, spec: Omit<SeedAnnotationsInput, 'itemId'>): Promise<{ ids: string[] }> =>
  whenFree(() => app.evaluate((_e, arg) => (globalThis as unknown as WithHooks).__learnTest.seedAnnotations(arg), { itemId, ...spec }));

/** A still-frame card made in the app gets its strokes filled to its room (200 by default); the page reads it again with `reload` to see it. */
export const fillFrameCard = (app: ElectronApplication, itemId: string, cardId: string, spec: { strokes?: number; points?: number } = {}): Promise<{ ids: string[] }> =>
  whenFree(() => app.evaluate((_e, arg) => (globalThis as unknown as WithHooks).__learnTest.fillFrameCard(arg), { itemId, cardId, ...spec }));

/** How many saves main has committed and how many it has refused since launch. */
export const annotationSaves = (app: ElectronApplication): Promise<{ ok: number; failed: number }> =>
  whenFree(() => app.evaluate(() => (globalThis as unknown as WithHooks).__learnTest.annotationSaves()));

/**
 * A save has finished: main has committed more saves than `since` (take `since = (await annotationSaves(app)).ok` before the
 * edit), and the shown reader's save chip reads "저장됨" (spec 7.7). Main's own count comes first, so it fails, after `timeoutMs`,
 * when nothing was saved. The chip is the one of the tab this page shows: a spec that waits for a save made behind another tab
 * passes `chip: false`.
 */
export async function waitSaved(page: Page, app: ElectronApplication, since: number, timeoutMs = 5_000, chip = true): Promise<void> {
  await expect.poll(async () => (await annotationSaves(app)).ok, { timeout: timeoutMs, message: 'main committed no new save' }).toBeGreaterThan(since);
  await expect(page.getByText('저장하는 중')).toHaveCount(0);
  if (chip) await expect(page.getByTestId('save-chip').filter({ visible: true })).toHaveAttribute('data-state', 'saved', { timeout: timeoutMs });
}
