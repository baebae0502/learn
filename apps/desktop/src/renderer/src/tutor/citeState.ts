import type { MaterialKey, SessionMaterialState, SourceChip } from '@learn/domain';
import type { PendingJump } from '../viewers/pdf/readerStore';
import { chipJump } from '../viewers/video/timeJump';
import type { CiteState } from './CitationChip';

/** What a chip needs to know of another material of the session to open its tab: the item, the revision it was added at, and its state. */
export interface OtherMaterial {
  itemId: string | null;
  revisionId: string | null;
  state: SessionMaterialState;
}

/** What a stored source's chip needs from the tab's reader: its revision and key, and the jumps that make a pressed chip go. */
export interface SourceTarget {
  revisionId: string | null;
  /** This tab's material's key (null while the thread is not read: the first material's). */
  key?: MaterialKey | null;
  /** A material of the session by its key, for a chip of another material than this tab's. */
  material?(key: MaterialKey): OtherMaterial | undefined;
  go(pageIndex: number, key: string, revisionId: string | null, paragraph?: { from: number; to: number; head: string } | null): void;
  goTime(startMs: number, revisionId: string | null): void;
  /** Opens another material's tab on this session and sends its reader to the place (spec 6.9). */
  goMaterial?(key: MaterialKey, jump: PendingJump): void;
}

/**
 * Where a source's chip goes (spec 6.9 L26): this tab's own material by the reader here, when the source's revision is the one open; another
 * material of the session by opening its tab, when that material is still active and the source was made of the revision it was added at.
 * Null: nothing to press.
 */
function route(s: SourceChip, target: SourceTarget): 'here' | { open(jump: PendingJump): void } | null {
  if (s.anchorId === null) return null;
  if (s.key === (target.key ?? 'A')) return s.revisionId === target.revisionId ? 'here' : null;
  const m = target.material?.(s.key);
  if (m === undefined || target.goMaterial === undefined || m.itemId === null || m.state !== 'active' || m.revisionId !== s.revisionId) return null;
  const open = target.goMaterial;
  return { open: (jump) => open(s.key, jump) };
}

/** A stored page source's chip: it goes where it is of this tab's document or another material's tab, else it says that revision is gone. */
export const pageSourceState = (s: SourceChip, target: SourceTarget, key: string): CiteState => {
  if (s.pageIndex === null) return { kind: 'lost' };
  const to = route(s, target);
  if (to === null) return { kind: 'lost' };
  const paragraph = s.paragraph ?? null;
  if (to === 'here') return { kind: 'go', onPress: () => (paragraph === null ? target.go(s.pageIndex!, key, s.revisionId) : target.go(s.pageIndex!, key, s.revisionId, paragraph)) };
  // The ring is that tab's: the jump carries the chip's key, and the tab that shows the place takes it as its current chip.
  return { kind: 'go', onPress: () => to.open({ kind: 'page', pageIndex: s.pageIndex!, query: '', ...(paragraph === null ? {} : { paragraph }), ring: { key, revisionId: s.revisionId } }) };
};

/** A stored time source's chip: it seeks to its cue where it is of this tab's recording or opens another material's tab at it, else it says that revision is gone. */
export const timeSourceState = (s: SourceChip, target: SourceTarget): CiteState => {
  if (s.startMs === null) return { kind: 'lost' };
  const to = route(s, target);
  if (to === null) return { kind: 'lost' };
  return { kind: 'go', onPress: () => (to === 'here' ? target.goTime(s.startMs!, s.revisionId) : to.open(chipJump(s.startMs!, s.revisionId))) };
};
