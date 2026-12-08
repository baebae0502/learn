/** The gap between the annotation and its pop-over, and the room the pop-over keeps from the stage's edges. */
const GAP = 8;
const EDGE = 8;
/** The gap under a highlight's or underline's ring: the text's next line is 1 px away, so the pop-over's edge stands just outside the ring (2 px). */
export const GAP_TEXT = 4;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Where the pop-over of an annotation stands (spec 6.5), in the coordinates of `room`, which is the scroll port: the pop-over never stands over a scroll bar: centred under the annotation's screen box (`gap` under it, 8 unless a mark of text asks for less), over it when the room
 * under it cannot hold the pop-over, kept 8 from the stage's edges. Null when the annotation has left the view (the pop-over closes).
 */
export function popoverPlace(box: Box, room: { width: number; height: number }, size: { width: 280; height: number }, gap: number = GAP): { left: number; top: number; flipped: boolean } | null {
  if (box.bottom < 0 || box.top > room.height || box.right < 0 || box.left > room.width) return null;
  const left = Math.max(EDGE, Math.min((box.left + box.right) / 2 - size.width / 2, room.width - size.width - EDGE));
  const below = box.bottom + gap;
  if (below + size.height <= room.height - EDGE) return { left, top: below, flipped: false };
  const above = box.top - gap - size.height;
  if (above >= EDGE) return { left, top: above, flipped: true };
  // Neither side holds it: the side with more room, pushed inside.
  const roomBelow = room.height - EDGE - below;
  const roomAbove = box.top - gap - EDGE;
  const flipped = roomAbove > roomBelow;
  const top = Math.max(EDGE, Math.min(flipped ? above : below, room.height - size.height - EDGE));
  return { left, top, flipped };
}
