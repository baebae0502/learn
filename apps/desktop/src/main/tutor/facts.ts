import type { LibraryRepository, ReadingRepository, SubtitlesRepository, TextRepository, TrackRef } from '@learn/db';
import {
  TUTOR_LIMITS, defaultTrack, isTimeSnapshot,
  type CiteMaterial, type CiteMaterials, type MaterialKey, type MaterialSnapshot, type ParagraphFacts, type ReadingLocator, type SessionMaterial, type TimeMedia,
} from '@learn/domain';
import type { AcpScope, OutlineSnapshot, ScopeMaterialInit } from './scope';

export interface FactsDeps {
  text: Pick<TextRepository, 'docFacts' | 'docPageCount' | 'pageCount' | 'paragraphs' | 'paragraphsReady' | 'paragraphsFailed'>;
  reading: Pick<ReadingRepository, 'get'>;
  subtitles: Pick<SubtitlesRepository, 'trackRefs' | 'lastCueEndMs'>;
  repo: Pick<LibraryRepository, 'getItem' | 'getAsset'>;
}

/** A page's paragraphs and how many start inside the characters a page is returned with; null while the file has no paragraphs to show. */
export function paragraphFactsOf(text: Pick<FactsDeps['text'], 'paragraphs'>, sha256: string, pageIndex: number): ParagraphFacts | null {
  const rows = text.paragraphs(sha256, pageIndex);
  if (rows.length === 0) return null;
  return { count: rows.length, shown: rows.filter((r) => r.from < TUTOR_LIMITS.charsPerPage).length };
}

interface Found { key: MaterialKey; itemId: string; revisionId: string; sha256: string; title: string; type: 'pdf' | 'video' | 'audio' }

/** A session's material as it is now: its item outside the trash, and the original that holds its text. */
function foundOf(d: FactsDeps, row: SessionMaterial): Found | null {
  if (row.itemId === null) return null;
  const item = d.repo.getItem(row.itemId);
  if (!item || (item.type !== 'pdf' && item.type !== 'video' && item.type !== 'audio')) return null;
  const asset = d.repo.getAsset(item.assetId);
  if (!asset) return null;
  return { key: row.key, itemId: item.id, revisionId: item.revisionId, sha256: asset.sha256, title: item.title, type: item.type };
}

/**
 * What the extractor found of a file's outline: none until its run says so (an empty one is an answer once the paragraphs are in). A file
 * whose v2 run failed has nothing more coming, so it answers at once with what it has — an outline that is none — instead of making a
 * reader wait for one.
 */
export function outlineOf(text: Pick<FactsDeps['text'], 'docFacts' | 'paragraphsReady' | 'paragraphsFailed'>, sha256: string): OutlineSnapshot | null {
  const facts = text.docFacts(sha256);
  const entries = facts?.outline.entries ?? [];
  if (facts === null || (entries.length === 0 && !text.paragraphsReady(sha256))) {
    return text.paragraphsFailed(sha256) ? { entries, complete: true, total: Math.max(facts?.outline.total ?? 0, entries.length) } : null;
  }
  return { entries, complete: true, total: Math.max(facts.outline.total, entries.length) };
}

function pdfPageCount(d: FactsDeps, f: Found, locator: ReadingLocator | undefined): number {
  return d.text.docPageCount(f.sha256)
    ?? (locator?.kind === 'pdf' ? locator.pages : undefined)
    ?? (d.text.pageCount(f.sha256) || 1);
}

/** The track a recording shows: the one its reading position had, while it is still attached, else the default one. */
function trackOf(refs: readonly TrackRef[], wanted: string | null | undefined): TrackRef | null {
  return refs.find((r) => r.assetId === wanted) ?? defaultTrack(refs);
}

const toTrack = (t: TrackRef | null) => (t === null ? null : { assetId: t.assetId, sha256: t.sha256, language: t.language, cues: t.cueCount });

function pdfOf(d: FactsDeps, f: Found, snapshot: MaterialSnapshot | null, shown: boolean): ScopeMaterialInit['material'] {
  const paragraphs = d.text.paragraphsReady(f.sha256);
  if (snapshot !== null && !isTimeSnapshot(snapshot)) {
    return { kind: 'pdf', pageCount: snapshot.pageCount, outline: { entries: snapshot.outline, complete: snapshot.outlineComplete, total: snapshot.outlineTotal }, readerPage: snapshot.pageIndex, paragraphs };
  }
  const locator = d.reading.get(f.itemId)?.locator;
  // A warm has no reader yet: the document stands at its start until the turn sets the numbers.
  return { kind: 'pdf', pageCount: pdfPageCount(d, f, locator), outline: outlineOf(d.text, f.sha256), readerPage: shown ? 0 : null, paragraphs };
}

function timeOf(d: FactsDeps, f: Found, snapshot: MaterialSnapshot | null, shown: boolean): ScopeMaterialInit['material'] {
  const media: TimeMedia = f.type === 'audio' ? 'audio' : 'video';
  const refs = d.subtitles.trackRefs(f.itemId);
  if (snapshot !== null && isTimeSnapshot(snapshot)) {
    return { kind: 'time', media, durationMs: snapshot.durationMs, readerMs: snapshot.timeMs, track: toTrack(trackOf(refs, snapshot.trackId)) };
  }
  const locator = d.reading.get(f.itemId)?.locator;
  const saved = locator?.kind === 'video' ? locator : undefined;
  const track = trackOf(refs, saved?.captions?.assetId);
  const durationMs = saved?.durationMs ?? (track === null ? null : d.subtitles.lastCueEndMs(track.sha256));
  return { kind: 'time', media, durationMs, readerMs: shown ? 0 : null, track: toTrack(track) };
}

/**
 * The scope of these active materials: the one on screen from the reader's snapshot, the others from what main keeps (the extractor's
 * page count and outline, the reading position, the cues) since main never opens a PDF or plays a recording. A material whose item or
 * original is gone is left out.
 */
export function scopeMaterialsOf(d: FactsDeps, active: readonly SessionMaterial[], onScreen: { key: MaterialKey; snapshot: MaterialSnapshot | null }): ScopeMaterialInit[] {
  const out: ScopeMaterialInit[] = [];
  for (const row of active) {
    if (row.state !== 'active') continue;
    const f = foundOf(d, row);
    if (f === null) continue;
    const shown = row.key === onScreen.key;
    const snapshot = shown ? onScreen.snapshot : null;
    out.push({
      key: f.key, itemId: f.itemId, revisionId: f.revisionId, sha256: f.sha256, title: f.title,
      material: f.type === 'pdf' ? pdfOf(d, f, snapshot, shown) : timeOf(d, f, snapshot, shown),
    });
  }
  return out;
}

/**
 * The check map of every material row: an active one from the scope while there is one (its numbers are what the turn read against) or the
 * facts, a removed one 'removed', a trashed or purged one 'inactive'. A document's paragraphs are the file's as they are now.
 */
export function citeMaterialsOf(d: FactsDeps, rows: readonly SessionMaterial[], scope?: Pick<AcpScope, 'materials'>): CiteMaterials {
  const map = new Map<MaterialKey, CiteMaterial | 'removed' | 'inactive'>();
  for (const row of rows) {
    if (row.state === 'removed') {
      map.set(row.key, 'removed');
      continue;
    }
    if (row.state !== 'active') {
      map.set(row.key, 'inactive');
      continue;
    }
    const held = scope?.materials.get(row.key);
    const f = held === undefined ? foundOf(d, row) : null;
    const sha256 = held?.sha256 ?? f?.sha256;
    if (sha256 === undefined) {
      // Taken to be there but unreadable now: its item or original went after the turn began.
      map.set(row.key, 'inactive');
      continue;
    }
    // The cite check needs a page count or a length and nothing else: the outline's JSON is not read for it.
    if (held !== undefined ? held.material.kind === 'pdf' : f!.type === 'pdf') {
      const pageCount = held?.material.kind === 'pdf' ? held.material.pageCount : pdfPageCount(d, f!, d.reading.get(f!.itemId)?.locator);
      map.set(row.key, { kind: 'pdf', pageCount, paragraphs: (p) => paragraphFactsOf(d.text, sha256, p) });
    } else {
      const m = held?.material ?? timeOf(d, f!, null, false);
      map.set(row.key, { kind: 'time', durationMs: m.kind === 'time' ? m.durationMs : null });
    }
  }
  return map;
}

/**
 * The check map of a scope's own materials (all a propose call may name): a document's page count and paragraph facts, a recording's length.
 * A key the scope does not hold is not in it, so a cite of it is outside ('key').
 */
export function scopeCiteMaterials(scope: Pick<AcpScope, 'materials'>, text: Pick<TextRepository, 'paragraphs'>): CiteMaterials {
  const map = new Map<MaterialKey, CiteMaterial>();
  for (const [key, sm] of scope.materials) {
    const m = sm.material;
    map.set(key, m.kind === 'pdf' ? { kind: 'pdf', pageCount: m.pageCount, paragraphs: (p) => paragraphFactsOf(text, sm.sha256, p) } : { kind: 'time', durationMs: m.durationMs });
  }
  return map;
}
