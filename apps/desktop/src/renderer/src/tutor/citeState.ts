import type { SourceChip } from '@learn/domain';
import type { CiteState } from './CitationChip';

/** What a stored source's chip needs from the tab's reader: its revision, and the jumps that make a pressed chip go. */
export interface SourceTarget {
  revisionId: string | null;
  go(pageIndex: number, key: string, revisionId: string | null): void;
  goTime(startMs: number, revisionId: string | null): void;
}

/** A stored page source's chip: it goes where its anchor's revision is the document open here, else it says that revision is gone. */
export const pageSourceState = (s: SourceChip, target: SourceTarget, key: string): CiteState =>
  s.anchorId !== null && s.pageIndex !== null && s.revisionId === target.revisionId ? { kind: 'go', onPress: () => target.go(s.pageIndex!, key, s.revisionId) } : { kind: 'lost' };

/** A stored time source's chip: it seeks to its cue where its revision is the one open here, else it says that revision is gone (no jump). */
export const timeSourceState = (s: SourceChip, target: SourceTarget): CiteState =>
  s.anchorId !== null && s.startMs !== null && s.revisionId === target.revisionId ? { kind: 'go', onPress: () => target.goTime(s.startMs!, s.revisionId) } : { kind: 'lost' };
