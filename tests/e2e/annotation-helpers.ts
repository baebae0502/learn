import { randomUUID } from 'node:crypto';
import { expect, type ElectronApplication, type Page } from '@playwright/test';
import type { AnnotationOp, AnnotationRecord, AnnotationsApplied, CardRecord } from '../../packages/domain/src/annotations';
import type { Result } from '../../packages/domain/src/result';
import type { LearnTestHooks, SeedAnnotationsInput } from '../../apps/desktop/src/main/test-hooks';
import { inMainTurn, type HookResult } from './helpers';

type WithHooks = { __learnTest: LearnTestHooks };
export type AnnotationRow = AnnotationRecord & { operationId: string; deletedAt: string | null };
export type CardRow = CardRecord & { operationId: string; deletedAt: string | null };

/**
 * A hook that reads the library runs in main through the inspector, which can land it inside a query the window is running;
 * better-sqlite3 then refuses it ("busy executing a query") before it reads anything, and it is asked again, a few times.
 * (The same busy-retry helpers.ts keeps privately; the hooks here are objects in main and positional here, as textHold is.)
 */
export async function whenFree<T>(run: () => Promise<T>): Promise<T> {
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
  whenFree(() => inMainTurn<HookResult<WithHooks['__learnTest'], 'annotations'>>(app, 'annotations', itemId));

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
  whenFree(() => inMainTurn<HookResult<WithHooks['__learnTest'], 'cards'>>(app, 'cards', itemId));

/** The text rows the body search reads, for the item's annotations. */
export const annotationTexts = (app: ElectronApplication, itemId: string) =>
  whenFree(() => inMainTurn<HookResult<WithHooks['__learnTest'], 'annotationTexts'>>(app, 'annotationTexts', itemId));

/** A frame's stored picture (sha256, size, byte count) or null. */
export const annotationImage = (app: ElectronApplication, id: string) =>
  whenFree(() => inMainTurn<HookResult<WithHooks['__learnTest'], 'annotationImage'>>(app, 'annotationImage', id));

/**
 * The next `n` saves fail as a full disk, a read-only library or another I/O error would make them (positional as holdReplies is). The failure
 * comes first in apply, before any check, so a batch the checks would refuse uses one up as well.
 */
export const failAnnotationSaves = (app: ElectronApplication, n: number, code: 'DISK_FULL' | 'PERMISSION_DENIED' | 'INTERNAL') =>
  inMainTurn<HookResult<WithHooks['__learnTest'], 'failAnnotationSaves'>>(app, 'failAnnotationSaves', ({ n, code }));

/** Highlights, notes, strokes or memos written on the item's original revision, 500 to a transaction; the ids in the order made. */
export const seedAnnotations = (app: ElectronApplication, itemId: string, spec: Omit<SeedAnnotationsInput, 'itemId'>): Promise<{ ids: string[] }> =>
  whenFree(() => inMainTurn<HookResult<WithHooks['__learnTest'], 'seedAnnotations'>>(app, 'seedAnnotations', ({ itemId, ...spec })));

/** A still-frame card made in the app gets its strokes filled to its room (200 by default); the page reads it again with `reload` to see it. */
export const fillFrameCard = (app: ElectronApplication, itemId: string, cardId: string, spec: { strokes?: number; points?: number } = {}): Promise<{ ids: string[] }> =>
  whenFree(() => inMainTurn<HookResult<WithHooks['__learnTest'], 'fillFrameCard'>>(app, 'fillFrameCard', ({ itemId, cardId, ...spec })));

/** How many saves main has committed and how many it has refused since launch. */
export const annotationSaves = (app: ElectronApplication): Promise<{ ok: number; failed: number }> =>
  whenFree(() => inMainTurn<HookResult<WithHooks['__learnTest'], 'annotationSaves'>>(app, 'annotationSaves'));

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

// ---- planting records through the page's store -----------------------------------------------------------------------------------------------

/** The part of the page's E2E hook (window.__learnAnnotations) that planting uses. */
interface PlantWin {
  __learnAnnotations: {
    toPdf(n: number, x: number, y: number): [number, number];
    getState(): { act(id: string, ops: unknown[], o: { when: 'now'; undo: boolean }): void };
  };
}

export type PlantSpec =
  | { type: 'highlight' | 'underline'; color: number; words: [number, number]; comment?: string; page?: number }
  | { type: 'note'; color: number; at: [number, number]; text?: string }
  | { type: 'ink'; color: number; size?: 1 | 2 | 3; points: Array<[number, number]> };

/** The words of page `n`: text offsets of the `a`-th to `b`-th word, from the reader's own text. */
export const spanOf = (page: Page, n: number, [a, b]: [number, number]) =>
  page.evaluate(async ([p, x, y]) => {
    const text = await window.__learnPdf!.pageText(p!);
    const all = [...text.matchAll(/\S+/g)];
    const first = all[Math.min(x!, all.length - 1)]!;
    const last = all[Math.min(y!, all.length - 1)]!;
    return { from: first.index!, to: last.index! + last[0].length };
  }, [n, a, b] as const);

/** Plants records on page 1 through the store: highlights and underlines on real words (anchored as a selection anchors them), notes and strokes at points of the page div (CSS px). */
export async function plant(page: Page, itemId: string, revisionId: string, specs: PlantSpec[]): Promise<string[]> {
  const ids: string[] = [];
  for (const spec of specs) {
    let anchor: unknown = null;
    if (spec.type === 'highlight' || spec.type === 'underline') {
      const n = spec.page ?? 0;
      const { from, to } = await spanOf(page, n, spec.words);
      // The selection is made and read in one turn of the page, and made again until it gives an anchor. A page drawn at a new scale hides its
      // text layer until it is drawn and the selection goes with it (anchorOfSelection: null), so a read in a later evaluate can meet a refit that
      // came in between: the reader's 'auto' refit after closePanel (Mac all 48798224524: the board group planted 2 ms after the panel went, and
      // a record with a null anchor reached act).
      await expect(async () => {
        anchor = await page.evaluate(async ([p, f, t]) => {
          (document.activeElement as HTMLElement | null)?.blur();
          await window.__learnPdf!.selectText(p!, f!, t!);
          const made = window.__learnPdf!.anchorOfSelection();
          window.getSelection()?.removeAllRanges();
          return made;
        }, [n, from, to] as const);
        expect(anchor, `the words ${spec.words[0]}–${spec.words[1]} of page ${n + 1} anchored`).not.toBeNull();
      }).toPass({ timeout: 10_000 });
    }
    ids.push(
      await page.evaluate(
        ([itemId, revisionId, spec, anchor]) => {
          const toPdf = (x: number, y: number) => (window as unknown as PlantWin).__learnAnnotations.toPdf(0, x, y);
          const s = spec as PlantSpec;
          const now = new Date().toISOString();
          const id = crypto.randomUUID();
          const common = { id, itemId: itemId as string, color: s.color, anchorId: '', version: 0, createdAt: now, updatedAt: now, originMessageId: null, image: null };
          const region = (quad: number[]) => ({ kind: 'pdf', revisionId: revisionId as string, precision: 'region', pageIndex: 0, quads: [quad], coordinateSpace: 'pdf-user-space' });
          let record: unknown;
          if (s.type === 'highlight' || s.type === 'underline') record = { ...common, type: s.type, anchor, body: { comment: s.comment ?? '' } };
          else if (s.type === 'note') {
            const [x, y] = toPdf(s.at[0], s.at[1]);
            record = { ...common, type: 'note', anchor: region([x, y, x, y, x, y, x, y]), body: { text: s.text ?? '노트' } };
          } else if (s.type === 'ink') {
            const flat = s.points.flatMap(([x, y]) => toPdf(x, y)).map((v) => Math.round(v * 100) / 100);
            const xs = flat.filter((_, i) => i % 2 === 0);
            const ys = flat.filter((_, i) => i % 2 === 1);
            const [x0, x1, y0, y1] = [Math.min(...xs) - 1, Math.max(...xs) + 1, Math.min(...ys) - 1, Math.max(...ys) + 1];
            record = { ...common, type: 'ink', anchor: region([x0, y1, x1, y1, x0, y0, x1, y0]), body: { size: s.size ?? 2, points: flat } };
          }
          (window as unknown as PlantWin).__learnAnnotations.getState().act(itemId as string, [{ kind: 'create', record } as never], { when: 'now', undo: true });
          return id;
        },
        [itemId, revisionId, spec, anchor] as const,
      ),
    );
  }
  return ids;
}
