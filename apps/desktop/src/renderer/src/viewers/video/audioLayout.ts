/** The line's floor keeps it ahead of the 17 px title; the ceiling keeps a tall stage from shouting. */
export const LINE_MIN_PX = 20;
const LINE_MAX_PX = 28;
const LINE_PER_HEIGHT = 0.036;
/** Under this stage height the tile is not drawn: the title and the line need the room. */
const TILE_MIN_STAGE_PX = 280;

/** Spec 5.2: the line size from the stage's height, and whether the tile fits. */
export function audioStageLayout(stageHeight: number): { lineSizePx: number; tile: boolean } {
  const h = Number.isFinite(stageHeight) ? stageHeight : 0;
  return { lineSizePx: Math.min(LINE_MAX_PX, Math.max(LINE_MIN_PX, h * LINE_PER_HEIGHT)), tile: h >= TILE_MIN_STAGE_PX };
}
