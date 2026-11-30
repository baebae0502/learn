import { memo, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { Check, Copy } from 'lucide-react';
import { citationCopyText, formatClock, pageReadsOf, readsPage, sourceCiteKey, storedCiteKey, type AgentId, type Cite, type ErrorCode, type ItemType, type MessageView, type PassageView, type SourceChip } from '@learn/domain';
import { t } from '../strings';
import { IconButton } from '../ui/Button';
import { cx } from '../ui/cx';
import { perfMarkLatest } from '../ui/perfMarks';
import { countRender } from '../ui/renderCount';
import { useCopyFeedback } from '../ui/useCopyFeedback';
import { useReaderScope } from '../viewers/readerScope';
import { AnswerText } from './AnswerText';
import { BubbleFrame } from './BubbleFrame';
import { CitationChip, type CiteState } from './CitationChip';
import { pageSourceState as sourceState, timeSourceState } from './citeState';
import { answerCheck, unverifiedForm, type AnswerMaterial } from './failureCopy';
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
export interface CiteTarget {
  kind: ItemType;
  revisionId: string | null;
  pageCount: number;
  durationMs: number;
  go(pageIndex: number, key: string, revisionId: string | null): void;
  goTime(startMs: number, revisionId: string | null): void;
  current: string | null;
}

/** What the answer's cites are checked against: the page count of a PDF, the length of a video or an audio. */
export const materialOf = (target: Pick<CiteTarget, 'kind' | 'pageCount' | 'durationMs'>): AnswerMaterial => (target.kind === 'pdf' ? { kind: 'pdf', pageCount: target.pageCount } : { kind: 'time', durationMs: target.durationMs });

/** The one line of how an answer ended, under it (spec 13 "답 아래"); a failure is its own notice. */
function endLine(m: MessageView): string | null {
  if (m.status === 'streaming' || m.status === 'failed') return null;
  if (m.stopReason === 'max_tokens' || m.stopReason === 'too_long') return words.cut;
  if (m.stopReason === 'max_turn_requests') return words.steps;
  if (m.stopReason === 'refusal') return words.refused;
  if (m.status === 'stopped' || m.stopReason === 'cancelled') return words.stopped;
  return null;
}

/** The chip a passage a question carried is shown as: the first text passage by its page, the first frame by its time (one material so far, so the first of each kind stands for the question). */
const passageChip = (p: PassageView): SourceChip => ({
  key: p.key, para: null, paragraph: null, pageIndex: p.pageIndex, atMs: p.atMs, startMs: null, frame: p.kind === 'frame', label: p.label, anchorId: p.anchorId, revisionId: p.revisionId, quote: p.quote,
});

/**
 * The user's turn (design-spec 2.6): on the right in the accent wash, the passage it carried on top (two lines, its page's chip) or the
 * video's frame it carried (its picture and its time chip), then
 * the sent-scope line at its right end. `shown`: the words the bubble says when they are not the stored text (a 원문 근거 요청 says
 * which pages to read first, in the user's words; its stored text is the agent's instruction). Memoised, as TutorBubble is.
 */
export const UserBubble = memo(function UserBubble({ message, answer, itemTitle, agent, target, shown }: { message: MessageView; answer: MessageView | null; itemTitle: string; agent: AgentId; target: CiteTarget; shown?: string }) {
  countRender('UserBubble');
  const passage = message.passages.find((p) => p.kind === 'text' || p.kind === 'frame');
  const attached = passage === undefined ? null : passageChip(passage);
  return (
    <div className="tutor-msg user" data-testid="tutor-question">
      <div className="bubble">
        {attached !== null && attached.frame && <BubbleFrame messageId={message.id} source={attached} target={target} />}
        {attached !== null && !attached.frame && (
          <div className="tutor-quote">
            <span className="q">{attached.quote ?? ''}</span>
            {attached.pageIndex !== null && (
              <CitationChip cite={{ key: attached.key, kind: 'page', pageIndex: attached.pageIndex, para: attached.para }} state={sourceState(attached, target, `${message.id}:attached`)} current={target.current === `${message.id}:attached`} />
            )}
          </div>
        )}
        <p>{shown ?? message.text}</p>
      </div>
      <SentScope question={message} answer={answer} itemTitle={itemTitle} agent={agent} kind={target.kind} durationMs={target.durationMs} />
    </div>
  );
});

/** Copies the answer with its cites as "(42쪽)", "(18:20)" and "(출처 없음)" (spec 8.3); the tooltip says 복사했습니다 for 1.5 s. */
function CopyAnswer({ message, durationMs }: { message: MessageView; durationMs: number }) {
  const { copied, copy } = useCopyFeedback('tutor');
  const verified = useMemo(() => new Set(message.sources.flatMap((s) => sourceCiteKey(s) ?? [])), [message.sources]);
  return (
    <>
      <IconButton icon={copied ? Check : Copy} size="small" label={copied ? words.copied : words.copy} tooltipOpen={copied} onPress={() => copy(citationCopyText(message.text, verified, { ...t.tutor.copy, time: (ms) => t.tutor.copy.time(formatClock(ms, durationMs)) }))} testId="tutor-copy" />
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
 * The tutor's turn (design-spec 2.6): the tool chips over it, the answer on the left in --fill-hover (full width while it comes), then
 * copy, the line of how it ended and — in a session of several agents — whose answer it is. While `live` (the answer coming, heard from
 * its start) a cite of a page this turn read is a chip at once, any other "확인 중"; once it ended, the stored sources decide.
 * A failed answer keeps the part that came, cut with "…", and its failure's notice in place of the foot (mockup ?state=8): what
 * stopped it — or, after a resend main refused (`refused`), that refusal — and 다시 보내기. A finished answer that cited pages it did not
 * read says so under its foot (failureCopy.unverifiedForm). Only the thread's `last` answer can be resent or asked again from the source
 * (the turn goes at the end): under an older one either notice keeps its title alone. `agent`: the session's.
 * Memoised: the column draws again for each piece of an answer, each tool notice and each page the reader turns, and a thread of a
 * hundred messages holds hundreds of react-aria controls (chips with tooltips, copy, the sent line). Every prop is stable for a bubble
 * that did not change — a message keeps its identity through the thread's structural sharing, `target` is memoised, `live` is null —
 * so only the answer that comes, and a bubble whose message or place changed, is drawn again.
 */
export const TutorBubble = memo(function TutorBubble({ message, live, mixed, target, agent, last = true, refused = null }: {
  message: MessageView;
  live: LiveTurn | null;
  mixed: boolean;
  target: CiteTarget;
  agent: AgentId;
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
      if (c.kind === 'time') {
        // While the answer comes no cue is known to have been returned (K29): "확인 중" until it ends, then the stored sources decide.
        const source = streaming ? undefined : sources.find((s) => sourceCiteKey(s) === storedCiteKey(c));
        const state: CiteState = streaming ? { kind: 'checking' } : source ? timeSourceState(source, target) : { kind: 'none', outside: target.kind === 'pdf' || (target.durationMs > 0 && c.atMs >= target.durationMs) };
        return <CitationChip cite={c} state={state} durationMs={target.durationMs} />;
      }
      const p = c.pageIndex;
      const current = target.current === key;
      if (target.kind !== 'pdf') return <CitationChip cite={c} state={streaming ? { kind: 'checking' } : { kind: 'none', outside: true }} current={current} />;
      // A paragraph is verified by a read that carried its marks, which the tool chips do not say: it stays "checking" until the answer ends.
      if (streaming) return <CitationChip cite={c} state={c.para === null && readsPage(reads, c.key, p) ? { kind: 'go', onPress: () => target.go(p, key, target.revisionId) } : { kind: 'checking' }} current={current} />;
      const source = sources.find((s) => sourceCiteKey(s) === storedCiteKey(c));
      return <CitationChip cite={c} state={source ? sourceState(source, target, key) : { kind: 'none', outside: c.key === 'A' && target.pageCount > 0 && p >= target.pageCount }} current={current} />;
    },
    [message.id, streaming, reads, sources, target],
  );
  const end = endLine(message);
  const by = mixed && message.agent !== null ? t.tutor.agentName(message.agent) : null;
  const failed = !streaming && message.status === 'failed';
  const timed = target.kind !== 'pdf';
  const check = useMemo(() => (streaming || failed ? null : answerCheck(message, materialOf({ kind: target.kind, pageCount: target.pageCount, durationMs: target.durationMs }))), [streaming, failed, message, target.kind, target.durationMs, target.pageCount]);
  const unverified = unverifiedForm(streaming ? 'streaming' : message.status, check, last, timed);
  const failure = failed ? (refused ?? (message.stopReason === 'interrupted' ? 'INTERRUPTED' : (message.errorCode ?? 'INTERNAL'))) : null;
  return (
    <div className={cx('tutor-msg tutor', streaming && 'is-streaming')} data-testid="tutor-answer" data-status={streaming ? 'streaming' : message.status}>
      <ToolChipRow tools={live?.tools ?? message.tools} running={live?.running ?? null} durationMs={timed ? target.durationMs : null} />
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
            {text !== '' && <CopyAnswer message={message} durationMs={target.durationMs} />}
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
        <UnverifiedNotice count={check.unverified.length} form={unverified} durationMs={timed ? target.durationMs : null} onReground={() => void regroundAnswer(scope, message.id)} />
      )}
    </div>
  );
});
