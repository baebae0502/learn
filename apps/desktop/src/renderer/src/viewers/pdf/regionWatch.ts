import type { PdfState } from './readerStore';

type Seen = Pick<PdfState, 'placed' | 'zoom' | 'rotation' | 'scale'> | null;

/**
 * What one change of the reader's state does to 영역 붙이기's mode (spec 4.2), `before` and `now` being the states on either side of it.
 * The reader's own choice of zoom (a number, or another preset) or a turn ends the mode. A fit that follows the stage (the tutor opening or
 * folding, the window) keeps its preset's name and only changes the scale: that is no choice, it cancels a drag in progress and nothing else.
 * Until the saved place is applied the zoom and the turn are the viewer's own start, and the restore then puts the saved ones in: no choice
 * either (as the zoom field, R39), so a mode turned on as the document opens stays through it. The document gone ends the mode.
 */
export function regionModeStep(before: Seen, now: Seen): 'end' | 'cancelDrag' | 'none' {
  if (now === null) return 'end';
  if (before?.placed === true && (now.zoom !== before.zoom || now.rotation !== before.rotation)) return 'end';
  return now.scale !== before?.scale ? 'cancelDrag' : 'none';
}
