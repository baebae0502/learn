import { memo, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { Check, Copy } from 'lucide-react';
import { pageReadsOf, readsPage, sourceCiteKey, storedCiteKey, type AgentId, type Cite, type ErrorCode, type ItemType, type MaterialKey, type MessageView, type Quad, type SessionMaterial } from '@learn/domain';
import { t } from '../strings';
import { IconButton } from '../ui/Button';
import { cx } from '../ui/cx';
import { perfMarkLatest } from '../ui/perfMarks';
import { countRender } from '../ui/renderCount';
import { useCopyFeedback } from '../ui/useCopyFeedback';
import type { PendingJump } from '../viewers/pdf/readerStore';
import { useReaderScope } from '../viewers/readerScope';
import { AnswerText } from './AnswerText';
import { answerCopyText, citeOutside } from './answerCopy';
import { BubblePassages } from './BubblePassages';
import { ProposalList } from './ProposalCard';
import { CitationChip, type CiteState } from './CitationChip';
import { pageSourceState as sourceState, timeSourceState, type SourceTarget } from './citeState';
import { answerCheck, leftTip, unverifiedForm, unverifiedOf, unverifiedTip } from './failureCopy';
import { SentScope } from './SentScope';
import { ToolChipRow } from './ToolChipRow';
import { TurnFailure } from './TurnFailure';
import { UnverifiedNotice } from './UnverifiedNotice';
import { regroundAnswer, resendAnswer } from './useSend';
import type { LiveTurn } from './useSessionThread';

const { answer: words } = t.tutor;

/**
 * What a chip needs from the reader of this tab: the item's kind, the document's revision, its page count (0 while not known:
 * knownPageCount) or a video's or audio's length (0 while not known), the jump to a page (0-based) that makes the pressed chip (`key`,
 * sending the reader into `revisionId`) the current one, the jump to a time (the cue's start; the playback state stays, the transcript
 * follows — K28, no ring), and which chip is ringed as current.
 */
export interface CiteTarget extends Omit<SourceTarget, 'go'> {
  kind: ItemType;
  revisionId: string | null;
  /** The session has had two or more materials: chips carry their material's letter (spec 6.9). */
  multi: boolean;
  /** Each recording's length by its material, for its clocks (this tab's own from its reader). */
  lengths: ReadonlyMap<MaterialKey, number>;
  pageCount: number;
  durationMs: number;
  /** This tab's material's key in the session (null while the thread is not read): a cite is "outside" only for this material. */
  key: MaterialKey | null;
  /** The session's materials by key, for the copied answer's legend. */
  titles: ReadonlyMap<MaterialKey, string>;
  /** The session's materials in key order: the sent list names each ("A 제목") and a read's key. */
  materials: readonly SessionMaterial[];
  go(pageIndex: number, key: string, revisionId: string | null, paragraph?: { from: number; to: number; head: string } | null): void;
  /** A region picture's press (spec 3.11): the page, and the region's rectangle outlined there for a moment. */
  goRegion(pageIndex: number, key: string, revisionId: string | null, quad: Quad | null): void;
  /** A jump of this tab's reader to what it holds (a saved proposal's note or check question — spec 13.5): it goes once the reader can show it. */
  jumpHere(jump: PendingJump): void;
  current: string | null;
}

/** The one line of how an answer ended, under it (spec 13 "답 아래"); a failure is its own notice. */
function endLine(m: MessageView): string | null {
  if (m.status === 'streaming' || m.status === 'failed') return null;
  if (m.stopReason === 'max_tokens' || m.stopReason === 'too_long') return words.cut;
  if (m.stopReason === 'max_turn_requests') return words.steps;
  if (m.stopReason === 'refusal') return words.refused;
  if (m.status === 'stopped' || m.stopReason === 'cancelled') return words.stopped;
  return null;
}

/**
 * The user's turn (design-spec 2.6): on the right in the accent wash, the passages it carried on top in the order they were attached
 * (BubblePassages: each with its own question), then the overall question — nothing when it was empty — and the sent-scope line at its
 * right end. `shown`: the words the bubble says when they are not the stored text (a 원문 근거 요청 says which pages to read first, in the
 * user's words; its stored text is the agent's instruction). Memoised, as TutorBubble is.
 */
export const UserBubble = memo(function UserBubble({ message, answer, itemTitle, agent, target, shown }: { message: MessageView; answer: MessageView | null; itemTitle: string; agent: AgentId; target: CiteTarget; shown?: string }) {
  countRender('UserBubble');
  const text = shown ?? message.text;
  return (
    <div className="tutor-msg user" data-testid="tutor-question">
      <div className="bubble">
        {message.passages.length > 0 && <BubblePassages message={message} target={target} />}
        {text !== '' && <p data-testid="tutor-question-text">{text}</p>}
      </div>
      <SentScope question={message} answer={answer} itemTitle={itemTitle} agent={agent} kind={target.kind} durationMs={target.durationMs} lengths={target.lengths} materials={target.materials} />
    </div>
  );
});

/** Copies the answer with its cites as "(42쪽)", "(18:20)" and "(출처 없음)" (spec 8.3); the tooltip says 복사했습니다 for 1.5 s. */
function CopyAnswer({ message, durationMs, titles, lengths }: { message: MessageView; durationMs: number; titles: ReadonlyMap<MaterialKey, string>; lengths: ReadonlyMap<MaterialKey, number> }) {
  const { copied, copy } = useCopyFeedback('tutor');
  return (
    <>
      <IconButton icon={copied ? Check : Copy} size="small" label={copied ? words.copied : words.copy} tooltipOpen={copied} onPress={() => copy(answerCopyText(message, durationMs, titles, lengths))} testId="tutor-copy" />
      <span className="visually-hidden" role="status">
        {copied ? words.copied : ''}
      </span>
    </>
  );
}

/**
 * tutor-perf's end of a send (T1a spec 15): `learn:tutor:first-text-paint` at the start of the frame that paints the first text of an
 * answer heard as it came in. Once per answer; a stored one drawn again marks nothing.
 */
function useFirstTextPaint(coming: boolean, hasText: boolean): void {
  const marked = useRef(false);
  useLayoutEffect(() => {
    if (!coming || !hasText || marked.current) return;
    marked.current = true;
    requestAnimationFrame(() => perfMarkLatest('tutor:first-text-paint'));
  }, [coming, hasText]);
}

/**
 * The tutor's turn (design-spec 2.6): the tool chips over it, the answer on the left in --fill-hover (full width while it comes), then copy,
 * the line of how it ended and — in a session of several agents — whose answer it is (or its failure's notice), the unverified notice, and last
 * the tutor's proposal cards (ProposalList, mockup ① — those heard so far while it comes, right under the text until the foot comes with the
 * end). While `live` (the answer coming, heard from its start) a cite of a page this turn read is a chip at once, any other "확인 중"; once it
 * ended, the stored sources decide.
 * A failed answer keeps the part that came, cut with "…", and its failure's notice in place of the foot (mockup ?state=8): what
 * stopped it — or, after a resend main refused (`refused`), that refusal — and 다시 보내기. A finished answer that cited pages it did not
 * read says so under its foot (failureCopy.unverifiedForm). Only the thread's `last` answer can be resent or asked again from the source
 * (the turn goes at the end): under an older one either notice keeps its title alone. `agent`: the session's.
 * Memoised: the column draws again for each piece of an answer, each tool notice and each page the reader turns, and a thread of a
 * hundred messages holds hundreds of react-aria controls (chips with tooltips, copy, the sent line). Every prop is stable for a bubble
 * that did not change — a message keeps its identity through the thread's structural sharing, `target` is memoised, `live` is null —
 * so only the answer that comes, and a bubble whose message or place changed, is drawn again.
 */
export const TutorBubble = memo(function TutorBubble({ message, live, mixed, target, agent, conversationId, last = true, refused = null }: {
  message: MessageView;
  live: LiveTurn | null;
  mixed: boolean;
  target: CiteTarget;
  agent: AgentId;
  /** The session the answer is in: what a proposal card's decision reads again. */
  conversationId: string;
  last?: boolean;
  refused?: ErrorCode | null;
}) {
  // The answer that comes is counted apart: the others are what a piece of it must leave alone (tutor.spec).
  countRender(live !== null ? 'TutorBubble:live' : 'TutorBubble');
  const scope = useReaderScope();
  const streaming = live !== null || message.status === 'streaming';
  const text = live?.text ?? message.text;
  useFirstTextPaint(live !== null, text !== '');
  const storedReads = useMemo(() => pageReadsOf(message.tools), [message.tools]);
  const reads = live?.readSoFar ?? storedReads;
  const sources = message.sources;
  const cite = useCallback(
    (c: Cite, ordinal: number) => {
      const key = `${message.id}:${ordinal}`;
      const own = c.key === (target.key ?? 'A');
      const material = target.multi ? { title: target.titles.get(c.key) ?? '' } : null;
      const lengthOf = target.lengths.get(c.key) ?? 0;
      // An unverified cite is told by main's reason when it has told, else by what this tab's reader can say of its own material.
      const none = (): CiteState => {
        const u = unverifiedOf(message.unverified, c);
        const outside = citeOutside(c, target);
        return u === undefined ? { kind: 'none', outside } : { kind: 'none', outside, tip: unverifiedTip(u, { ...(target.material?.(c.key) ? { state: target.material(c.key)!.state } : {}), durationMs: lengthOf }) };
      };
      // A verified cite of a material that has left the session since (removed, in the trash, deleted) is not pressable and says why, as an
      // unverified one does; any other lost chip keeps the revision's words.
      const kept = (state: CiteState): CiteState => {
        const m = state.kind === 'lost' && !own ? target.material?.(c.key) : undefined;
        return m === undefined || m.state === 'active' ? state : { kind: 'lost', tip: leftTip(c.key, m.state) };
      };
      if (c.kind === 'time') {
        // While the answer comes no cue is known to have been returned (K29): "확인 중" until it ends, then the stored sources decide.
        const source = streaming ? undefined : sources.find((s) => sourceCiteKey(s) === storedCiteKey(c));
        const state: CiteState = streaming ? { kind: 'checking' } : source ? kept(timeSourceState(source, target)) : none();
        return <CitationChip cite={c} state={state} durationMs={lengthOf} material={material} />;
      }
      const p = c.pageIndex;
      const current = target.current === key;
      if (own && target.kind !== 'pdf' && citeOutside(c, target)) return <CitationChip cite={c} state={streaming ? { kind: 'checking' } : none()} current={current} material={material} />;
      // A paragraph is verified by a read that carried its marks, which the tool chips do not say: it stays "checking" until the answer ends;
      // so does a page of another material (its stored source decides).
      if (streaming) return <CitationChip cite={c} state={own && c.para === null && readsPage(reads, c.key, p) ? { kind: 'go', onPress: () => target.go(p, key, target.revisionId) } : { kind: 'checking' }} current={current} material={material} />;
      const source = sources.find((s) => sourceCiteKey(s) === storedCiteKey(c));
      return <CitationChip cite={c} state={source ? kept(sourceState(source, target, key)) : none()} current={current} material={material} />;
    },
    [message.id, message.unverified, streaming, reads, sources, target],
  );
  const end = endLine(message);
  const by = mixed && message.agent !== null ? t.tutor.agentName(message.agent) : null;
  const failed = !streaming && message.status === 'failed';
  const timed = target.kind !== 'pdf';
  const check = useMemo(() => (streaming || failed ? null : answerCheck(message)), [streaming, failed, message]);
  const unverified = unverifiedForm(streaming ? 'streaming' : message.status, check, last, timed);
  const failure = failed ? (refused ?? (message.stopReason === 'interrupted' ? 'INTERRUPTED' : (message.errorCode ?? 'INTERNAL'))) : null;
  return (
    <div className={cx('tutor-msg tutor', streaming && 'is-streaming')} data-testid="tutor-answer" data-status={streaming ? 'streaming' : message.status}>
      <ToolChipRow tools={live?.tools ?? message.tools} running={live?.running ?? null} durationMs={timed ? target.durationMs : null} lengths={target.lengths} multi={target.multi} />
      {text !== '' && (
        <div className="body" data-testid="tutor-answer-text">
          <AnswerText text={text} streaming={streaming} cite={cite} end={failed ? <span className="tutor-cut" aria-hidden="true">{words.cutMark}</span> : undefined} />
        </div>
      )}
      {failure !== null ? (
        <TurnFailure code={failure} phase="during" agent={message.agent ?? agent} form={last ? 'full' : 'title'} onResend={() => void resendAnswer(scope, message.id)} />
      ) : (
        !streaming &&
        (text !== '' || end !== null || by !== null) && (
          <div className="tutor-foot-row">
            {text !== '' && <CopyAnswer message={message} durationMs={target.durationMs} titles={target.titles} lengths={target.lengths} />}
            {end !== null && (
              <span className="t-footnote c-secondary tutor-ended" data-testid="tutor-ended">
                {end}
              </span>
            )}
            {by !== null && <span className="t-footnote c-tertiary tutor-by">{by}</span>}
          </div>
        )
      )}
      {unverified !== 'none' && check !== null && (
        <UnverifiedNotice check={check} form={unverified} onReground={() => void regroundAnswer(scope, message.id)} />
      )}
      <ProposalList message={message} live={live} target={target} conversationId={conversationId} />
    </div>
  );
});
