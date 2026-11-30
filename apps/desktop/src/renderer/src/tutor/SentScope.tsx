import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, FlaskConical, Send } from 'lucide-react';
import { Button } from 'react-aria-components';
import { formatClock, type AgentId, type ItemType, type MessageView, type SentScope as Sent } from '@learn/domain';
import { t } from '../strings';
import { Icon } from '../ui/Icon';
import { mergeToolChips } from './toolChips';

const { scope } = t.tutor;

/** What a control inside the conversation log says when the user's reading there should not be moved by the log following its bottom. */
export const HOLD_FOLLOW = 'tutor-hold-follow';

/** The pages the answer read, as the list says them once its turn ended: "41–42쪽, 57쪽", or "없음". */
function pagesRead(answer: MessageView): string {
  const runs = mergeToolChips(answer.tools).flatMap((v) => (v.kind === 'read' ? [scope.pages(v.from + 1, v.to + 1)] : []));
  return runs.length === 0 ? scope.none : runs.join(', ');
}

/** The transcript the answer read, merged like its chips: "0:00–0:30, 1:10–1:40", or "없음". */
function transcriptRead(answer: MessageView, durationMs: number): string {
  const runs = mergeToolChips(answer.tools).flatMap((v) => (v.kind === 'transcript' ? [`${formatClock(v.fromMs, durationMs)}–${formatClock(v.toMs, durationMs)}`] : []));
  return runs.length === 0 ? scope.none : runs.join(', ');
}

/**
 * Whether the question's picture went, as M8b's line says it: the old record's own word, else the new record's counts (a frame among
 * the passages, and whether any picture was left unsent for an agent that takes none).
 */
export function pictureSent(sent: Pick<Sent, 'frame' | 'passages' | 'imagesUnsent'> | null | undefined): 'sent' | 'unsupported' | undefined {
  if (sent?.frame !== undefined) return sent.frame;
  if (sent?.passages === undefined || sent.passages.frames === 0) return undefined;
  return sent.imagesUnsent !== undefined && sent.imagesUnsent > 0 ? 'unsupported' : 'sent';
}

/**
 * The sent line's counts per material (K37): a PDF counts its selection and the material, a video the screen that went and the material,
 * an audio — with nothing to attach — the material alone (no count that is always 0).
 */
export function sentSummary(kind: ItemType, sent: Sent): Array<{ icon: 'send' | 'book-open'; label: string }> {
  const material = { icon: 'book-open' as const, label: scope.material };
  if (kind === 'audio') return [material];
  if (kind === 'video') return [{ icon: 'send', label: scope.screen(sent.frame === 'sent' ? 1 : 0) }, material];
  return [{ icon: 'send', label: scope.selection(sent.selection) }, material];
}

/**
 * The sent-scope line under a question (spec 8.5, ADR-0013 1): what went out — the selection, 0 or 1 — and what the agent was let
 * read — this one item. No memory count until there is one to count. Its name is the words it shows (label in name); the approved
 * sentence that says what they count is its description. A press opens the list: what was sent (the question or the
 * reground request, the selection's page, the earlier turns sent again), the item, the pages the answer read once it ended, the agent.
 */
export function SentScope({ question, answer, itemTitle, agent, kind, durationMs }: { question: MessageView; answer: MessageView | null; itemTitle: string; agent: AgentId; kind: ItemType; durationMs: number }) {
  const [open, setOpen] = useState(false);
  const listRef = useRef<HTMLDListElement>(null);
  // The list opens below its line: it is brought into view, so a line at the log's bottom does not hide the list it just opened.
  useEffect(() => {
    const list = listRef.current;
    if (!open || list === null) return;
    // The user is reading what they opened: the column stops following the bottom (the answer under the list would push it out again).
    list.closest('[role="log"]')?.dispatchEvent(new CustomEvent(HOLD_FOLLOW));
    list.scrollIntoView({ block: 'nearest' });
  }, [open]);
  const listId = useId();
  const describedBy = useId();
  const text = question.passages.find((p) => p.kind === 'text');
  const picture = question.passages.find((p) => p.kind === 'frame');
  const n = question.sent?.selection ?? (question.passages.length === 0 ? 0 : 1);
  const shown = pictureSent(question.sent);
  const counts = sentSummary(kind, { selection: n, replayedTurns: 0, preamble: false, ...(shown === undefined ? {} : { frame: shown }) });
  const frames = shown === 'sent' ? 1 : 0;
  const replayed = question.sent?.replayedTurns ?? 0;
  const ended = answer !== null && answer.status !== 'streaming';
  const by = answer?.agent ?? agent;
  return (
    <div className="tutor-scope-row">
      <Button className="tutor-scope" aria-describedby={describedBy} aria-expanded={open} aria-controls={open ? listId : undefined} onPress={() => setOpen((o) => !o)} data-testid="sent-scope">
        {counts.map((c, k) => (
          <Fragment key={c.icon}>
            {k > 0 && (
              <>
                <span className="dot">·</span>{' '}
              </>
            )}
            <Icon icon={c.icon === 'send' ? Send : BookOpen} size="sm" />
            <span className="num">{c.label}</span>
            {k < counts.length - 1 && ' '}
          </Fragment>
        ))}
        <Icon icon={open ? ChevronUp : ChevronDown} size="xs" />
      </Button>
      <span id={describedBy} hidden>
        {kind === 'audio' ? scope.audioName : kind === 'video' ? scope.videoName(frames) : scope.name(n)}
      </span>
      {open && (
        <dl ref={listRef} className="tutor-scope-list" id={listId} data-testid="sent-scope-list">
          <dt>{scope.sent}</dt>
          <dd>
            <div>{question.kind === 'reground' ? scope.reground : scope.question}</div>
            {text?.pageIndex != null && <div>{scope.selectionAt(text.pageIndex + 1)}</div>}
            {picture !== undefined && (
              <div data-testid="sent-scope-frame">
                {t.tutor.frame.sent(picture.atMs === null ? picture.label : formatClock(picture.atMs, durationMs))}
                {shown === 'unsupported' && <span className="unsent">{t.tutor.frame.unsentTail}</span>}
              </div>
            )}
            {replayed > 0 && <div>{scope.replayed(replayed)}</div>}
          </dd>
          <dt>{scope.open}</dt>
          <dd>{itemTitle}</dd>
          {ended && (
            <>
              <dt>{kind === 'pdf' ? scope.read : scope.transcript}</dt>
              <dd>{kind === 'pdf' ? pagesRead(answer) : transcriptRead(answer, durationMs)}</dd>
            </>
          )}
          <dt>{scope.agent}</dt>
          <dd className="agent">
            {by === 'fake' && <Icon icon={FlaskConical} size="sm" />}
            {t.tutor.agentName(by)}
          </dd>
        </dl>
      )}
    </div>
  );
}
