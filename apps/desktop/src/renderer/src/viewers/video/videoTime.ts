const whole = (ms: number): number => (Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0);

export { formatClock } from '@learn/domain';

/** The time as a screen reader says it (the scrubber's aria-valuetext): "1시간 2분 3초", without the zero parts that end it. */
export function spokenClock(ms: number): string {
  const total = whole(ms);
  const h = Math.floor(total / 3600);
  const m = Math.floor(total / 60) % 60;
  const s = total % 60;
  const parts: string[] = [];
  if (h > 0) parts.push(`${h}시간`);
  if (m > 0 || (h > 0 && s > 0)) parts.push(`${m}분`);
  if (s > 0 || parts.length === 0) parts.push(`${s}초`);
  return parts.join(' ');
}
