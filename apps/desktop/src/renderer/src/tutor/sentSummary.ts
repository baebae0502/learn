import type { MessageView, SentScope } from '@learn/domain';
import { t } from '../strings';

const { scope } = t.tutor;

export interface SentCount {
  icon: 'send' | 'book-open';
  label: string;
}

/**
 * The sent line's counts (spec 3.12, L9): "구간 N" (spans and runs of sentences) and "그림 N" (the pictures that went) after one `send`,
 * "자료 N" after `book-open`; a count of 0 is not drawn, and a question with nothing attached keeps "자료 N" alone. An older record says
 * it in its own words: `selection` (0 or 1) is the spans, `frame: 'sent'` is one picture, and it opened one material. The two `send`
 * counts share one icon: the caller draws it before the first of them.
 */
export function sentSummary(sent: SentScope): SentCount[] {
  const sections = sent.passages === undefined ? sent.selection : sent.passages.text + sent.passages.cues;
  const pictures = sent.passages === undefined ? (sent.frame === 'sent' ? 1 : 0) : Math.max(0, sent.passages.regions + sent.passages.frames - (sent.imagesUnsent ?? 0));
  return [
    ...(sections > 0 ? [{ icon: 'send' as const, label: scope.passages(sections) }] : []),
    ...(pictures > 0 ? [{ icon: 'send' as const, label: scope.pictures(pictures) }] : []),
    { icon: 'book-open', label: scope.materials(sent.materials ?? 1) },
  ];
}

/**
 * What the sent line counts for a question: its stored record; a question with none (an older row, or one main left out) is drawn from
 * its passages — spans and runs of sentences are 구간, a screen is a picture that went — and one material.
 */
export function sentOf(question: Pick<MessageView, 'sent' | 'passages'>): SentScope {
  if (question.sent !== null) return question.sent;
  const sections = question.passages.filter((p) => p.kind === 'text' || p.kind === 'cues').length;
  const picture = question.passages.some((p) => p.kind === 'frame' || p.kind === 'region');
  return { selection: sections, replayedTurns: 0, preamble: false, ...(picture ? { frame: 'sent' as const } : {}) };
}

/** Whether the pictures of the question stayed home: the agent takes none (a new record's count, or an older record's own word). */
export const picturesUnsent = (sent: Pick<SentScope, 'frame' | 'imagesUnsent'>): boolean => sent.frame === 'unsupported' || (sent.imagesUnsent ?? 0) > 0;

/** The line as it is read: what went (the groups that have a count), what the agent was let read, and that a press opens the list. */
export function sentDescription(sent: SentScope): string {
  const sentParts = sentSummary(sent).filter((c) => c.icon === 'send').map((c) => scope.counted(c.label));
  const head = sentParts.length === 0 ? '' : `보낸 것 ${sentParts.join(', ')}, `;
  return `${head}읽게 열어 둔 것 ${scope.counted(scope.materials(sent.materials ?? 1))} — 누르면 목록이 열립니다`;
}
