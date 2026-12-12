/**
 * Whether the agent button's state words ("· 로그인 필요") fit beside the rest of the composer's foot. All widths are measured in the
 * running window (so the font and the 글자 크기 are the real ones). The button's own room is the foot's width less the other items and
 * the gaps between the items; the button needs its `baseWidth` (everything but the words) and the words' `stateWidth`.
 *
 * A width right at the edge must not flicker: shown words are never cut (they stay only while they fit), and hidden words come back
 * only with HYSTERESIS px to spare, so a width at the edge settles on one answer. The measures do not depend on whether the words are shown (`baseWidth` and `stateWidth` are
 * the button's without and the words' own), so a change of the answer cannot move the next one.
 */
export const HYSTERESIS = 2;

export interface FootMeasure {
  footWidth: number;
  /** Every in-flow item of the foot but the agent button (a spacer counts, with width 0). */
  otherWidths: readonly number[];
  gap: number;
  baseWidth: number;
  stateWidth: number;
  shown: boolean;
}

export function stateWordsFit(m: FootMeasure): boolean {
  const items = m.otherWidths.length + 1;
  const room = m.footWidth - m.otherWidths.reduce((a, b) => a + b, 0) - m.gap * (items - 1) - m.baseWidth;
  return m.stateWidth <= (m.shown ? room : room - HYSTERESIS);
}

/** What the status of the moment ("답하는 중…") is measured against: the foot, its other in-flow items at their full widths (a spacer 0), the gap. */
export interface StatusMeasure {
  footWidth: number;
  otherWidths: readonly number[];
  gap: number;
  statusWidth: number;
  shown: boolean;
}

/**
 * Whether the status fits whole in the foot (design-spec 6 튜터 입력창): its room is the foot less every other item at its full width — the agent
 * button's too, which the foot would squeeze to make room — and the gaps. Not a fixed panel width: the font, the 글자 크기 and the foot's buttons
 * decide. A shown status goes as soon as it misses; a hidden one comes back with HYSTERESIS px to spare.
 */
export function statusFits(m: StatusMeasure): boolean {
  const room = m.footWidth - m.otherWidths.reduce((a, b) => a + b, 0) - m.gap * m.otherWidths.length;
  return m.statusWidth <= (m.shown ? room : room - HYSTERESIS);
}
