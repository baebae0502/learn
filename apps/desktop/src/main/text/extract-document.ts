import fsp from 'node:fs/promises';
import * as pdfjsWorker from 'pdfjs-dist/build/pdf.worker.mjs';
import { getDocument, PasswordException, VerbosityLevel } from 'pdfjs-dist';
import { buildPageText, cleanPageText, guardStoredText, outlineEntries, TEXT_LIMITS } from '@learn/domain';
import { FsDataFactory } from './data-factory';
import type { ExtractRequest, OutlineEntry, WorkerMessage } from './messages';
import { clipParagraphs, paragraphsOfText, splitParagraphs, type ParaItem } from './paragraphs';

type Send = (m: WorkerMessage) => void;

/** The part of a pdf.js text item the worker reads. */
interface TextItemLike {
  str?: unknown;
  hasEOL?: unknown;
  transform?: unknown;
  width?: unknown;
  height?: unknown;
}

/** An outline that takes longer than this to read is left out: the page texts matter more. */
const OUTLINE_MS = 2000;

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** An item the paragraph rules can read; a missing or odd transform reads as one that is not horizontal. */
function paraItem(item: TextItemLike & { str: string }): ParaItem {
  const t = Array.isArray(item.transform) && item.transform.length >= 6 ? item.transform.slice(0, 6).map(num) : [0, 0, 0, 0, 0, 0];
  return { str: item.str, hasEOL: item.hasEOL === true, transform: t, width: num(item.width), height: num(item.height) };
}

/** One page's items read within the page limit; a longer page is cut and its stream cancelled. */
async function readPage(stream: ReadableStream<{ items: unknown[] }>, maxChars: number): Promise<ParaItem[]> {
  const reader = stream.getReader();
  const items: ParaItem[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      for (const item of value.items as TextItemLike[]) {
        if (typeof item.str !== 'string') continue;
        const eol = item.hasEOL === true;
        // An item with neither text nor a line end changes nothing, so the list is as long as the characters it came from.
        if (item.str === '' && !eol) continue;
        items.push(paraItem(item as TextItemLike & { str: string }));
        length += item.str.length + (eol ? 1 : 0);
      }
      if (length > maxChars) {
        await reader.cancel();
        break;
      }
    }
  } finally {
    reader.releaseLock();
  }
  return items;
}

/** The outline within the time, or none. */
async function readOutline(pdf: Awaited<ReturnType<typeof getDocument>['promise']>): Promise<{ total: number; entries: OutlineEntry[] }> {
  const none = { total: 0, entries: [] };
  let late = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof none>((resolve) => {
    timer = setTimeout(() => {
      late = true;
      resolve(none);
    }, OUTLINE_MS);
  });
  const read = (async () => {
    const nodes = await pdf.getOutline();
    const found = await outlineEntries(pdf, nodes, () => late);
    const pages = pdf.numPages;
    return { total: found.total, entries: found.entries.map((e) => (e.pageIndex !== null && e.pageIndex >= pages ? { ...e, pageIndex: null } : e)) };
  })().catch(() => none);
  try {
    return await Promise.race([read, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The paragraphs of a page's stored text. They are made from every item of the page; when the text was cut, only the ranges
 * inside the cut stay, and when the cut text is not the beginning of the whole page's text (a cut inside a whitespace run
 * or a hyphen join) the stored text is one paragraph.
 */
function paragraphsOf(items: readonly ParaItem[], cut: boolean, stored: string): Array<[number, number]> {
  const ranges = cut
    ? cleanPageText(buildPageText(items).text).startsWith(stored)
      ? clipParagraphs(splitParagraphs(items), stored)
      : paragraphsOfText(stored)
    : splitParagraphs(items);
  return ranges.map(([from, to]) => [from, to]);
}

/**
 * Opens one PDF with pdf.js in this process and sends its page texts in batches. Never throws: the outcome is always
 * a done or failed message. The file is untrusted input, which is why only the worker opens it.
 */
export async function extractDocument(req: ExtractRequest, send: Send): Promise<void> {
  const { jobId, limits } = req;
  const failed = (reason: 'locked' | 'damaged' | 'too-large'): void => send({ type: 'failed', jobId, reason });
  let loadingTask: ReturnType<typeof getDocument> | null = null;
  try {
    // pdf.js makes its "worker" in this thread from globalThis.pdfjsWorker when there is no Worker to start; imports are
    // hoisted, so the assignment sits here, before the first getDocument.
    (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = pdfjsWorker;
    let data: Uint8Array;
    try {
      if ((await fsp.stat(req.file)).size > limits.maxFileBytes) return failed('too-large');
      data = new Uint8Array(await fsp.readFile(req.file));
    } catch {
      return failed('damaged');
    }
    let pdf: Awaited<ReturnType<typeof getDocument>['promise']>;
    try {
      loadingTask = getDocument({
        data,
        BinaryDataFactory: FsDataFactory,
        cMapUrl: `${req.assetsDir}/cmaps/`,
        cMapPacked: true,
        standardFontDataUrl: `${req.assetsDir}/standard_fonts/`,
        useWorkerFetch: false,
        isOffscreenCanvasSupported: false,
        isImageDecoderSupported: false,
        useWasm: false,
        disableFontFace: true,
        useSystemFonts: false,
        enableXfa: false,
        verbosity: VerbosityLevel.ERRORS,
      } as Parameters<typeof getDocument>[0]);
      pdf = await loadingTask.promise;
    } catch (error) {
      return failed(error instanceof PasswordException ? 'locked' : 'damaged');
    }
    const numPages = pdf.numPages;
    send({ type: 'opened', jobId, pages: numPages });
    send({ type: 'outline', jobId, ...(await readOutline(pdf)) });

    const last = Math.min(numPages, limits.maxPages);
    let truncated = numPages > limits.maxPages;
    let batch: string[] = [];
    let batchParas: Array<Array<[number, number]>> = [];
    let batchFrom = req.startPage;
    let batchChars = 0;
    let docChars = 0;
    let next = req.startPage;
    const flush = (): void => {
      if (batch.length === 0) return;
      send({ type: 'pages', jobId, from: batchFrom, texts: batch, paras: batchParas });
      batchFrom += batch.length;
      batch = [];
      batchParas = [];
      batchChars = 0;
    };
    try {
      for (; next < last; ) {
        const page = await pdf.getPage(next + 1);
        let text: string;
        let paras: Array<[number, number]>;
        try {
          const items = await readPage(page.streamTextContent(), limits.maxPageChars);
          // The page text is v1's, character for character: the raw text is cut where v1 cut it, before it is cleaned.
          const raw = buildPageText(items).text;
          text = guardStoredText(cleanPageText(raw.slice(0, limits.maxPageChars)), limits.maxPageChars);
          paras = paragraphsOf(items, raw.length > limits.maxPageChars, text);
        } finally {
          page.cleanup();
        }
        const room = limits.maxDocChars - docChars;
        if (text.length > room) {
          text = guardStoredText(text, room);
          paras = clipParagraphs(paras, text) as Array<[number, number]>;
          truncated = true;
        }
        docChars += text.length;
        batch.push(text);
        batchParas.push(paras);
        batchChars += text.length;
        next += 1;
        if (batch.length >= TEXT_LIMITS.batchPages || batchChars >= TEXT_LIMITS.batchChars) flush();
        if (docChars >= limits.maxDocChars) {
          truncated = true;
          break;
        }
      }
    } catch {
      // A page pdf.js cannot read ends the document as damaged; the unsent rest of the batch is dropped with it.
      return failed('damaged');
    }
    flush();
    send({ type: 'done', jobId, pages: next, truncated });
  } finally {
    if (loadingTask) await loadingTask.destroy().catch(() => {});
  }
}
