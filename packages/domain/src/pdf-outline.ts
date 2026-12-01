/** The part of a pdf.js document that turns a destination into a page. */
export interface OutlineSource {
  getDestination(name: string): Promise<unknown[] | null>;
  getPageIndex(ref: unknown): Promise<number>;
}

/** The part of a pdf.js outline node the rows are made from. */
export interface OutlineNodeLike {
  title: string;
  dest: string | unknown[] | null;
  url?: string | null;
  items: readonly OutlineNodeLike[];
}

export interface OutlineRow {
  /** The path from the top: '0.2.1' is the second child's third child... of the first entry. */
  id: string;
  title: string;
  depth: number;
  dest: string | unknown[] | null;
  url: string | null;
  children: OutlineRow[];
}

/** An entry without a title is still an entry the reader can go to. */
const UNTITLED = '–';

const titleOf = (node: OutlineNodeLike): string => {
  const title = node.title.trim();
  return title === '' ? UNTITLED : title;
};

export function outlineRows(nodes: readonly OutlineNodeLike[] | null, parent = '', depth = 0): OutlineRow[] {
  if (!nodes) return [];
  return nodes.map((node, i) => {
    const id = parent === '' ? String(i) : `${parent}.${i}`;
    return {
      id,
      title: titleOf(node),
      depth,
      dest: node.dest ?? null,
      url: node.url ?? null,
      children: outlineRows(node.items, id, depth + 1),
    };
  });
}

/** Every row in reading order, children after their parent. */
export function flattenOutline(rows: readonly OutlineRow[]): OutlineRow[] {
  return rows.flatMap((row) => [row, ...flattenOutline(row.children)]);
}

/** The page number (from 1) a destination points at, or null when it names none. */
export async function pageOfDestination(doc: OutlineSource, dest: string | unknown[]): Promise<number | null> {
  const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
  const target = explicit?.[0];
  if (target === null || target === undefined) return null;
  if (typeof target === 'number') return target + 1;
  if (typeof target === 'object') return (await doc.getPageIndex(target)) + 1;
  return null;
}

export const OUTLINE_ENTRY_LIMITS = { entries: 300, title: 300, depth: 8, scanned: 100_000 } as const;

const cutTitle = (title: string): string => {
  if (title.length <= OUTLINE_ENTRY_LIMITS.title) return title;
  const cut = title.slice(0, OUTLINE_ENTRY_LIMITS.title);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
};

/**
 * The worker's outline message (spec 7.3): the flattened rows in reading order, the first 300 of them, titles cut to 300,
 * depth capped at 8, pages from 0. The walk is iterative and stops counting at a hundred thousand entries — the file is
 * untrusted. A deadline that has passed, or any failure, leaves no outline at all.
 */
export async function outlineEntries(
  doc: OutlineSource,
  nodes: readonly OutlineNodeLike[] | null,
  deadline: () => boolean,
): Promise<{ total: number; entries: Array<{ title: string; depth: number; pageIndex: number | null }> }> {
  const none = { total: 0, entries: [] };
  if (!nodes || nodes.length === 0) return none;
  const kept: Array<{ node: OutlineNodeLike; depth: number }> = [];
  let total = 0;
  const stack: Array<{ node: OutlineNodeLike; depth: number }> = [];
  for (let i = nodes.length - 1; i >= 0; i--) stack.push({ node: nodes[i]!, depth: 0 });
  while (stack.length > 0 && total < OUTLINE_ENTRY_LIMITS.scanned) {
    const at = stack.pop()!;
    total += 1;
    if (kept.length < OUTLINE_ENTRY_LIMITS.entries) kept.push(at);
    // Entries past the 300 sent are only counted.
    for (let i = at.node.items.length - 1; i >= 0; i--) stack.push({ node: at.node.items[i]!, depth: at.depth + 1 });
  }
  const entries: Array<{ title: string; depth: number; pageIndex: number | null }> = [];
  for (const { node, depth } of kept) {
    if (deadline()) return none;
    let pageIndex: number | null = null;
    if (node.dest !== null && node.dest !== undefined) {
      try {
        const page = await pageOfDestination(doc, node.dest);
        if (page !== null && Number.isInteger(page) && page >= 1) pageIndex = page - 1;
      } catch {
        // An entry whose destination is broken just has no page.
      }
    }
    if (deadline()) return none;
    entries.push({ title: cutTitle(titleOf(node)), depth: Math.min(depth, OUTLINE_ENTRY_LIMITS.depth), pageIndex });
  }
  return { total, entries };
}
