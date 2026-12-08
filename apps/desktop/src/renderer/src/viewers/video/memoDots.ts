import type { AnnotationColor, AnnotationRecord } from '@learn/domain';
import { t } from '../../strings';
import { memoClock, timedRecords } from './memoRows';

export interface MemoDot {
  id: string;
  atMs: number;
  /** 0–1 along the track. */
  left: number;
  color: AnnotationColor;
  tip: string;
  kind: 'memo' | 'frame';
}

/** The tip's text is the first line, cut at 40 characters (by code point, so a Korean syllable or an emoji is never split). */
const TIP_CHARS = 40;
const firstLine = (text: string): string => {
  const line = (text.split(/\r?\n/, 1)[0] ?? '').trim();
  const chars = Array.from(line);
  return chars.length > TIP_CHARS ? `${chars.slice(0, TIP_CHARS).join('').trimEnd()}…` : line;
};

/**
 * The dots of the scrubber (spec 9.5): one for each memo and card at its share of the duration. They come in the order they are drawn, so the later
 * one (by time, then by the time made) lies over an earlier one inside 8 px.
 */
export function memoDots(records: readonly AnnotationRecord[], durationMs: number): MemoDot[] {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return [];
  return timedRecords(records).map((r) => {
    const at = r.anchor.kind === 'video' || r.anchor.kind === 'audio' ? r.anchor.startMs : 0;
    const clock = memoClock(at, durationMs);
    const text = firstLine(r.body.text);
    return { id: r.id, atMs: at, left: Math.min(1, Math.max(0, at / durationMs)), color: r.color, kind: r.type, tip: r.type === 'frame' ? t.annotations.memos.tipFrame(clock, text) : t.annotations.memos.tip(clock, text) };
  });
}
