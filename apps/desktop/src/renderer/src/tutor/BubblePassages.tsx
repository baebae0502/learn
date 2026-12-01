import { useRef, useState } from 'react';
import { ChevronDown, ChevronUp, MessageCircleQuestion } from 'lucide-react';
import { Button as AriaButton } from 'react-aria-components';
import { cueWordsOf, formatClock, type MessageView, type PassageView, type Quad, type SourceChip } from '@learn/domain';
import { t } from '../strings';
import { Icon } from '../ui/Icon';
import { CitationChip, type CiteState } from './CitationChip';
import { pageSourceState, timeSourceState } from './citeState';
import type { CiteTarget } from './Bubble';
import { chipLabel, passageWhere } from './passageText';
import { HOLD_FOLLOW } from './SentScope';
import { useMessageImage } from './useMessageImage';

const words = t.tutor.passage;

/** How many passages stand whole before the fold: those after them that carry no question of their own are folded away (spec 3.11 L8). */
const BEFORE_FOLD = 3;

/** The chip a stored passage is shown as: the shape the cite-state rules read. */
const sourceOf = (p: PassageView): SourceChip => ({
  key: p.key, para: null, paragraph: null, pageIndex: p.pageIndex, atMs: p.atMs, startMs: p.startMs, frame: p.kind === 'frame', label: p.label, anchorId: p.anchorId, revisionId: p.revisionId, quote: p.quote,
});

/** A stored screen's chip: it seeks to its time where its revision is the one open here, else it says that revision is gone. */
const frameState = (s: SourceChip, target: CiteTarget): CiteState => (s.atMs === null ? { kind: 'lost' } : timeSourceState({ ...s, startMs: s.atMs }, target));

/** A region's box inside 160 × 120: the picture's own shape (the stored size, swapped by nothing — it is the drawn picture's), so the rounding lands on the picture and no bars show. */
export function regionBox(image: { width: number; height: number } | null): { width: number; height: number } {
  if (image === null || image.width <= 0 || image.height <= 0) return { width: 160, height: 120 };
  return { width: Math.round(Math.min(160, (120 * image.width) / image.height)), height: Math.round(Math.min(120, (160 * image.height) / image.width)) };
}

/**
 * A picture a question carried (spec 3.11): a screen's at most 160 × 90 on the stage's colour, a region's 160 × 120 on the content's,
 * contained. While this window's turn for it is sent its chip's address is drawn, else the stored one, read by the passage's number. A
 * press on it goes where its chip goes.
 */
function PassagePicture({ messageId, p, name, onPress }: { messageId: string; p: PassageView; name: string; onPress: (() => void) | undefined }) {
  const url = useMessageImage(messageId, true, p.ordinal);
  return (
    <div className={p.kind === 'frame' ? 'bp-image is-frame' : 'bp-image'} role="img" aria-label={name} data-testid={p.kind === 'frame' ? 'bubble-frame' : 'bubble-region'} data-loaded={url === null ? undefined : ''} onClick={onPress} style={p.kind === 'region' ? regionBox(p.image) : undefined}>
      {url !== null && <img src={url} alt="" draggable={false} />}
    </div>
  );
}

/** One passage of a user's turn: its number, its words or its picture, the chip that goes to its place, and its own question. */
function BubblePassage({ messageId, p, numbered, target }: { messageId: string; p: PassageView; numbered: boolean; target: CiteTarget }) {
  const source = sourceOf(p);
  const material = target.multi ? { title: target.titles.get(p.key) ?? '' } : null;
  const n = p.ordinal + 1;
  const ringKey = `${messageId}:passage${n}`;
  const text = p.kind === 'text';
  const pageState = p.kind === 'cues' ? timeSourceState(source, target) : p.kind === 'frame' ? frameState(source, target) : pageSourceState(source, target, ringKey);
  // A region goes to its page and outlines its own rectangle there (spec 3.11), where a span's chip outlines the page.
  const state: CiteState =
    p.kind === 'region' && pageState.kind === 'go' && p.pageIndex !== null
      ? { ...pageState, onPress: () => target.goRegion(p.pageIndex!, p.key, p.revisionId, (p.quad as Quad | null | undefined) ?? null) }
      : pageState;
  // A clock is written by its own material's length: another material's recording is not cut to this tab's.
  const length = target.multi ? (target.lengths.get(p.key) ?? 0) : target.durationMs;
  const atMs = p.kind === 'cues' ? (p.startMs ?? p.atMs ?? 0) : (p.atMs ?? 0);
  const clock = formatClock(atMs, length);
  return (
    <div className="bubble-passage" role="group" aria-label={chipLabel(p, length)} data-testid="bubble-passage" data-kind={p.kind} data-n={n}>
      {numbered && (
        <span className="bp-marks">
          <span className="passage-num" aria-hidden="true" data-testid="bubble-passage-num">
            {n}
          </span>
        </span>
      )}
      <div className="bp-main">
        {(text || p.kind === 'cues') && (
          <div className="bp-quote" data-testid="bubble-passage-quote">
            {p.kind === 'cues' ? cueWordsOf(p.quote ?? '') : (p.quote ?? '')}
          </div>
        )}
        {(p.kind === 'frame' || p.kind === 'region') && (
          <PassagePicture
            messageId={messageId}
            p={p}
            name={p.kind === 'frame' ? t.tutor.frame.bubble(clock) : words.bubblePicture((p.pageIndex ?? 0) + 1)}
            onPress={state.kind === 'go' ? state.onPress : undefined}
          />
        )}
        {p.kind === 'text' || p.kind === 'region' ? (
          p.pageIndex !== null && <CitationChip cite={{ key: p.key, kind: 'page', pageIndex: p.pageIndex, para: null }} state={state} current={target.current === ringKey} placement="top" material={material} />
        ) : (
          <CitationChip cite={{ key: p.key, kind: 'time', atMs }} {...(p.kind === 'cues' ? { range: passageWhere(p, length) } : {})} state={state} durationMs={length} testId={p.kind === 'frame' ? 'bubble-frame-time' : 'cite-chip'} placement="top" material={material} />
        )}
        {p.question !== null && (
          <p className="bp-q" data-testid="bubble-passage-question">
            <Icon icon={MessageCircleQuestion} size="sm" />
            <span>{p.question}</span>
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * What a user's turn carried (spec 3.11, approved mockup ①), on top of its question in the order the user attached it: each passage
 * with its number (when there are several), its words or picture, its place chip and its own question. The first three stand whole;
 * from the fourth on a passage without a question is folded behind "붙인 것 N개 더 보기" ("접기" folds it again) — one with a question never is.
 * Whether it is open is this bubble's own state. Opening one inside the conversation log holds the log's following of its bottom (the
 * user is reading what they opened).
 */
export function BubblePassages({ message, target }: { message: MessageView; target: CiteTarget }) {
  const [open, setOpen] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const passages = message.passages;
  const folded = passages.filter((p, i) => i >= BEFORE_FOLD && p.question === null).length;
  const shown = open ? passages : passages.filter((p, i) => i < BEFORE_FOLD || p.question !== null);
  const numbered = passages.length > 1;
  return (
    <div className="bubble-passages" data-testid="bubble-passages">
      {shown.map((p) => (
        <BubblePassage key={p.ordinal} messageId={message.id} p={p} numbered={numbered} target={target} />
      ))}
      {folded > 0 && (
        <AriaButton
          ref={more}
          className="passage-more"
          aria-expanded={open}
          onPress={() => {
            more.current?.closest('[role="log"]')?.dispatchEvent(new CustomEvent(HOLD_FOLLOW));
            setOpen((o) => !o);
          }}
          data-testid="bubble-passages-more"
        >
          <Icon icon={open ? ChevronUp : ChevronDown} size="xs" />
          {open ? words.less : words.more(folded)}
        </AriaButton>
      )}
    </div>
  );
}
