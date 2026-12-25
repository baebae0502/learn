/**
 * The word a context click takes on the Mac (spec 5.5).
 *
 * macOS selects the word under a right-click (or a ctrl+click) that is not inside the selection, and the menu that opens is for that word. Chromium
 * does it in the `contextmenu` event's default action: ContextMenuController::ShowContextMenu calls
 * SelectionController::UpdateSelectionForContextMenuEvent (Chromium 152, Electron 44), after every listener and only when none prevented it. A
 * listener never sees that word, so on the Mac run 48703731432 the stage asked for nothing and main's edit menu (복사하기 alone) opened over the
 * word. The stage takes the word itself, as the Mac would, and asks for the selection menu.
 */

const words = new Intl.Segmenter(undefined, { granularity: 'word' });

/** The words of `text` a caret at `offset` stands in or at an end of (two where two words meet with nothing between): start and end offsets. */
export function wordsAt(text: string, offset: number): Array<{ start: number; end: number }> {
  const found: Array<{ start: number; end: number }> = [];
  for (const s of words.segment(text)) {
    if (s.index > offset) break;
    const end = s.index + s.segment.length;
    if (s.isWordLike === true && offset <= end) found.push({ start: s.index, end });
  }
  return found;
}

/**
 * The word of a PDF text layer under a window point, as a range, or null where the point is not on a word's own box: on a space, on punctuation,
 * in a margin, off the text layer (Blink takes a word only over text).
 */
export function wordUnder(x: number, y: number): Range | null {
  const caret = document.caretRangeFromPoint(x, y);
  const node = caret?.startContainer;
  if (!caret || !(node instanceof Text) || !node.parentElement?.closest('.pdfViewer .textLayer')) return null;
  for (const w of wordsAt(node.data, caret.startOffset)) {
    const range = document.createRange();
    range.setStart(node, w.start);
    range.setEnd(node, w.end);
    if ([...range.getClientRects()].some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)) return range;
  }
  return null;
}
