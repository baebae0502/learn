import { formatClock, type MaterialKey, type TimeMedia, type VerifiedCite } from '@learn/domain';
import { mainStrings } from '../strings';

/** The material a verified cite is of, as the place is stamped with it: its revision, and for a recording its media and length (null: not known). */
export type PlaceMaterial = { revisionId: string; kind: 'pdf' } | { revisionId: string; kind: 'time'; media: TimeMedia; durationMs: number | null };

/** One verified cite as the place it is stored at (a source of the answer, or a proposal's place), with its label. */
export type VerifiedPlace =
  | { kind: 'page'; key: MaterialKey; revisionId: string; pageIndex: number; para: number | null; chunkId: number | null; label: string }
  | { kind: 'time'; key: MaterialKey; revisionId: string; media: TimeMedia; atMs: number; startMs: number; endMs: number; label: string };

/**
 * The one mapping from a verified cite to its stored place: a page by mainStrings' page label, a paragraph with its page and the stored row
 * `chunkOf` finds (null: none), a time on the cue it met, written by formatClock at the material's own length. null: the cite and the material
 * are of different kinds. The answer's sources and a proposal's place both come from here, so a card and a chip of the same place agree.
 */
export function placeOfVerified(v: VerifiedCite, material: PlaceMaterial, chunkOf: (pageIndex: number, para: number) => number | null): VerifiedPlace | null {
  if (v.kind === 'page') {
    if (material.kind !== 'pdf') return null;
    return {
      kind: 'page', key: v.key, revisionId: material.revisionId, pageIndex: v.pageIndex, para: v.para,
      chunkId: v.para === null ? null : chunkOf(v.pageIndex, v.para),
      label: v.para === null ? mainStrings.tutor.pageLabel(v.pageIndex + 1) : mainStrings.tutor.paragraphLabel(v.pageIndex + 1, v.para + 1),
    };
  }
  if (material.kind !== 'time') return null;
  return {
    kind: 'time', key: v.key, revisionId: material.revisionId, media: material.media, atMs: v.atMs, startMs: v.cue.startMs, endMs: v.cue.endMs,
    label: formatClock(v.atMs, material.durationMs ?? v.atMs),
  };
}
