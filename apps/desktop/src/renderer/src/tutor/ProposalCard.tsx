import { useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import { ChevronDown, CircleCheck, CircleSlash, Info, ListChecks, StickyNote, Trash2 } from 'lucide-react';
import { Button as AriaButton } from 'react-aria-components';
import type { MessageView, ProposalView, TutorProposalInput } from '@learn/domain';
import { AnswerFold } from '../annotations/AnswerFold';
import { t } from '../strings';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { Icon } from '../ui/Icon';
import type { PendingJump } from '../viewers/pdf/readerStore';
import type { CiteTarget } from './Bubble';
import { CitationChip, type CiteState } from './CitationChip';
import { pageSourceState, timeSourceState } from './citeState';
import { leftTip } from './failureCopy';
import { decide } from './proposalActions';
import { cardLine, cardName, proposalCite, proposalSource } from './proposalState';
import type { LiveTurn } from './useSessionThread';

const { proposal: words } = t.tutor;

/** A lost chip of another material that left the session since says why, as the answer's chips do (Bubble's `kept`). */
function keptState(state: CiteState, v: ProposalView, target: CiteTarget): CiteState {
  const m = state.kind === 'lost' && v.key !== (target.key ?? 'A') ? target.material?.(v.key) : undefined;
  return m === undefined || m.state === 'active' ? state : { kind: 'lost', tip: leftTip(v.key, m.state) };
}

/** The chip's look of the proposal's place: its material's letter in a session of several, a time's clock by that material's length. */
const chipLook = (v: ProposalView, target: CiteTarget) => ({
  cite: proposalCite(v),
  durationMs: target.lengths.get(v.key) ?? 0,
  material: target.multi ? { title: target.titles.get(v.key) ?? '' } : null,
});

/** The place chip of a card (spec 13.5): the citation chip's own part; it goes to the place, another material's in that material's tab (T1b 6.9). */
function PlaceChip({ v, messageId, target }: { v: ProposalView; messageId: string; target: CiteTarget }) {
  const ring = `${messageId}:proposal:${v.ordinal}`;
  const source = proposalSource(v);
  const state = keptState(v.place.kind === 'time' ? timeSourceState(source, target) : pageSourceState(source, target, ring), v, target);
  return <CitationChip {...chipLook(v, target)} state={state} current={target.current === ring} testId="proposal-place" />;
}

/**
 * The chip of an accepted card's line: it goes to what accepting made — the note (its mark flashes) or time memo, or the check question's row —,
 * by this tab's reader when the material is this tab's, else by opening that material's tab. A material that left the session says why.
 */
function MadeChip({ v, jump, target }: { v: ProposalView; jump: PendingJump; target: CiteTarget }) {
  const own = v.key === (target.key ?? 'A');
  const m = own ? undefined : target.material?.(v.key);
  const goMaterial = target.goMaterial;
  const state: CiteState = own
    ? { kind: 'go', onPress: () => target.jumpHere(jump) }
    : m !== undefined && m.state === 'active' && m.itemId !== null && goMaterial !== undefined
      ? { kind: 'go', onPress: () => goMaterial(v.key, jump) }
      : { kind: 'lost', ...(m !== undefined && m.state !== 'active' ? { tip: leftTip(v.key, m.state) } : {}) };
  return <CitationChip {...chipLook(v, target)} state={state} testId="proposal-made" />;
}

/**
 * A note's text (spec 13.5): line breaks kept, text nodes only (the model's words); past eight lines it is cut there and "더 보기" shows the rest
 * (the text then takes the focus the button had). Measured against the drawn lines, so a narrower column that wraps it further cuts it too.
 */
function NoteText({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, text]);
  return (
    <>
      <p ref={ref} className={cx('pc-text', !open && 'is-clamped')} tabIndex={-1} data-testid="proposal-text">
        {text}
      </p>
      {!open && cut && (
        <AriaButton
          className="btn btn-plain btn-small has-icon leading pc-more"
          aria-expanded={false}
          onPress={() => {
            setOpen(true);
            ref.current?.focus({ preventScroll: true });
          }}
          data-testid="proposal-more"
        >
          <Icon icon={ChevronDown} size="xs" />
          {words.more}
        </AriaButton>
      )}
    </>
  );
}

/**
 * One proposal under its answer: the card while it waits, else its line (cardLine). The card (spec 13.5): the head — the kind's icon 16, its name
 * and the place chip —, the body — a note's text, or a check question and its folded answer (AnswerFold) —, and the actions — 버리기 (plain) at the
 * start, the save (the default button) at the end. Its Tab order is the chip, 정답 보기, 버리기, the save. While the answer comes the actions are off
 * with that reason; after a press the card is busy until main answers and a second press does nothing (the buttons keep the focus: no pending
 * state, whose announcement would outlive the button it names once the card is a line). A decision made from inside the card hands the focus
 * to the first control of what stands in its place (the line's chip, 되살리기; the card's chip again after 되살리기).
 */
function Proposal({ view: v, messageId, streaming, target, conversationId }: { view: ProposalView; messageId: string; streaming: boolean; target: CiteTarget; conversationId: string }) {
  const line = cardLine(v);
  const root = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  // The guard itself is a ref: two presses in one tick come before the state's render, and the second would send a second call.
  const pending = useRef(false);
  const handOff = useRef(false);
  const run = async (action: TutorProposalInput['action']) => {
    if (pending.current) return;
    pending.current = true;
    handOff.current = root.current?.contains(document.activeElement) ?? false;
    setBusy(true);
    try {
      const r = await decide(conversationId, { messageId, ordinal: v.ordinal, action });
      if (r === 'failed') handOff.current = false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  useLayoutEffect(() => {
    if (!handOff.current) return;
    handOff.current = false;
    root.current?.querySelector<HTMLElement>('a, button, [tabindex="0"]')?.focus();
  }, [line.kind]);

  if (line.kind !== 'card') {
    return (
      <div ref={root} className="proposal-card is-line" role="status" aria-busy={busy || undefined} data-testid="proposal-line" data-line={line.kind} data-kind={v.kind} data-ordinal={v.ordinal}>
        {line.kind === 'accepted' && (
          <>
            <Icon icon={CircleCheck} size="sm" className="c-success" />
            <span className="pl-text">{line.text}</span>
            <MadeChip v={v} jump={line.jump} target={target} />
          </>
        )}
        {line.kind === 'removed' && (
          <>
            <Icon icon={Trash2} size="sm" className="c-tertiary" />
            <span className="pl-text">{line.text}</span>
          </>
        )}
        {line.kind === 'dismissed' && (
          <>
            <Icon icon={CircleSlash} size="sm" className="c-tertiary" />
            <span className="pl-text">{words.dismissed}</span>
            <Button variant="plain" size="small" onPress={() => void run('restore')} testId="proposal-restore">
              {words.restore}
            </Button>
          </>
        )}
      </div>
    );
  }
  const note = v.kind === 'note';
  const save = note ? words.saveNote : words.saveCheck;
  const off = { isDisabled: streaming, disabledReason: words.receiving };
  return (
    <div ref={root} className="proposal-card" role="group" aria-label={cardName(v, { multi: target.multi })} aria-busy={busy || undefined} data-testid="proposal-card" data-kind={v.kind} data-ordinal={v.ordinal}>
      <div className="pc-head">
        <Icon icon={note ? StickyNote : ListChecks} />
        <span className="pc-kind">{note ? words.note : words.check}</span>
        <PlaceChip v={v} messageId={messageId} target={target} />
      </div>
      {note ? (
        <NoteText text={v.note?.text ?? ''} />
      ) : (
        <>
          <p className="pc-text" data-testid="proposal-text">
            {v.check?.question ?? ''}
          </p>
          <AnswerFold answer={v.check?.answer ?? ''} testId="proposal-answer" />
        </>
      )}
      <div className="pc-actions">
        <Button variant="plain" size="small" {...off} tipName={words.dismiss} onPress={() => void run('dismiss')} testId="proposal-dismiss">
          {words.dismiss}
        </Button>
        <span className="spacer" />
        <Button variant="primary" size="small" {...off} tipName={save} onPress={() => void run('accept')} testId="proposal-save">
          {save}
        </Button>
      </div>
    </div>
  );
}

/**
 * The answer's proposals (spec 13.5), under its text: Learn's line, then each card or the line that stands for it, in the order they were proposed.
 * While the answer comes, those heard so far stand at once (the live turn's); the stored ones are the thread's, which a decision patches. The
 * actions wait for the turn to end: `live` (heard from its start) or the stored answer still streaming.
 */
export function ProposalList({ message, live, target, conversationId }: { message: MessageView; live: LiveTurn | null; target: CiteTarget; conversationId: string }): JSX.Element | null {
  const proposals = useMemo(() => {
    if (live === null || live.proposals.length === 0) return message.proposals;
    const byOrdinal = new Map(live.proposals.map((p) => [p.ordinal, p] as const));
    for (const p of message.proposals) byOrdinal.set(p.ordinal, p);
    return [...byOrdinal.values()].sort((a, b) => a.ordinal - b.ordinal);
  }, [live, message.proposals]);
  if (proposals.length === 0) return null;
  const streaming = live !== null || message.status === 'streaming';
  return (
    <div className="tutor-proposals" data-testid="tutor-proposals">
      <p className="tutor-learn-note" data-testid="tutor-learn-note">
        <Icon icon={Info} size="sm" />
        <span>{words.learnNote}</span>
      </p>
      {proposals.map((v) => (
        <Proposal key={v.ordinal} view={v} messageId={message.id} streaming={streaming} target={target} conversationId={conversationId} />
      ))}
    </div>
  );
}
