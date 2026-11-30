import type { SentScope } from '@learn/domain';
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
