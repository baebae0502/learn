import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, FlaskConical, Send } from 'lucide-react';
import { Button } from 'react-aria-components';
import { formatClock, type AgentId, type ItemType, type MaterialKey, type MessageView, type SessionMaterial } from '@learn/domain';
import { t } from '../strings';
import { Icon } from '../ui/Icon';
import { sentRow } from './passageText';
import { picturesUnsent, sentDescription, sentOf, sentSummary } from './sentSummary';
import { mergeChips } from './toolChips';

const { scope } = t.tutor;

/** What a control inside the conversation log says when the user's reading there should not be moved by the log following its bottom. */
export const HOLD_FOLLOW = 'tutor-hold-follow';

/** What an answer read or found, as the list says it: each run with its material's letter when the session has several, "없음" for none. */
function listed(runs: ReadonlyArray<{ key: MaterialKey | null; text: string }>, multi: boolean): string {
  const words = runs.map((r) => (multi && r.key !== null ? scope.keyed(r.key, r.text) : r.text));
  return words.length === 0 ? scope.none : words.join(', ');
}

/** The pages the answer read, as the list says them once its turn ended: "41–42쪽, 57쪽", or "없음". */
function pagesRead(answer: MessageView, multi: boolean): { text: string; any: boolean } {
  const runs = mergeChips(answer.tools).flatMap((v) => (v.kind === 'read' ? [{ key: v.key, text: scope.pages(v.from + 1, v.to + 1) }] : []));
  return { text: listed(runs, multi), any: runs.length > 0 };
}

/** The transcript the answer read, merged like its chips and written by each recording's own length: "0:00–0:30, 1:10–1:40", or "없음". */
function transcriptRead(answer: MessageView, durationMs: number, lengths: ReadonlyMap<MaterialKey, number>, multi: boolean): { text: string; any: boolean } {
  const runs = mergeChips(answer.tools).flatMap((v) => {
    if (v.kind !== 'transcript') return [];
    const length = v.key === null ? durationMs : (lengths.get(v.key) ?? 0);
    return [{ key: v.key, text: `${formatClock(v.fromMs, length)}–${formatClock(v.toMs, length)}` }];
  });
  return { text: listed(runs, multi), any: runs.length > 0 };
}

/** The searches that found places, as the list says them: "‘세포 신호’ · 12곳". */
const foundBy = (answer: MessageView): string[] => mergeChips(answer.tools).flatMap((v) => (v.kind === 'search' ? [scope.foundValue(v.query, v.places)] : []));

/**
 * The sent-scope line under a question (spec 3.12, ADR-0013 1): what went out — 구간, 그림, a count of 0 left out — and what the agent was
 * let read — 자료. Its name is the words it shows (label in name); the sentence that says what they count is its description. A press
 * opens the list: what was sent (the question or the reground request, each passage by its number — "1 · 42쪽 구간 — ‘…’" — and the
 * earlier turns sent again), the item, the pages the answer read once it ended, the agent.
 */
export function SentScope({ question, answer, itemTitle, agent, kind, durationMs, lengths, materials }: { question: MessageView; answer: MessageView | null; itemTitle: string; agent: AgentId; kind: ItemType; durationMs: number; lengths: ReadonlyMap<MaterialKey, number>; materials: readonly SessionMaterial[] }) {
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
  const sent = sentOf(question);
  const counts = sentSummary(sent);
  const unsent = picturesUnsent(sent);
  const replayed = question.sent?.replayedTurns ?? 0;
  const ended = answer !== null && answer.status !== 'streaming';
  const by = answer?.agent ?? agent;
  const multi = materials.length >= 2;
  // The materials the agent was let read: the active ones, each by its letter and title; a single-material session names its item.
  const opened = materials.filter((m) => m.state === 'active');
  const pages = ended ? pagesRead(answer, multi) : null;
  const heard = ended ? transcriptRead(answer, durationMs, lengths, multi) : null;
  const found = ended ? foundBy(answer) : [];
  return (
    <div className="tutor-scope-row">
      <Button className="tutor-scope" aria-describedby={describedBy} aria-expanded={open} aria-controls={open ? listId : undefined} onPress={() => setOpen((o) => !o)} data-testid="sent-scope">
        {counts.map((c, k) => (
          <Fragment key={c.label}>
            {k > 0 && (
              <>
                <span className="dot">·</span>{' '}
              </>
            )}
            {/* One send mark for the groups that went, as the approved line draws them. */}
            {(c.icon !== 'send' || counts[k - 1]?.icon !== 'send') && <Icon icon={c.icon === 'send' ? Send : BookOpen} size="sm" />}
            <span className="num">{c.label}</span>
            {k < counts.length - 1 && ' '}
          </Fragment>
        ))}
        <Icon icon={open ? ChevronUp : ChevronDown} size="xs" />
      </Button>
      <span id={describedBy} hidden>
        {sentDescription(sent)}
      </span>
      {open && (
        <dl ref={listRef} className="tutor-scope-list" id={listId} data-testid="sent-scope-list">
          <dt>{scope.sent}</dt>
          <dd>
            <div>{question.kind === 'reground' ? scope.reground : scope.question}</div>
            {question.passages.map((p) => (
              <div key={p.ordinal} className="passage-row" data-testid="sent-scope-passage" data-kind={p.kind} data-n={p.ordinal + 1}>
                {sentRow(p.ordinal + 1, p, unsent && (p.kind === 'frame' || p.kind === 'region'), multi ? (lengths.get(p.key) ?? 0) : durationMs)}
              </div>
            ))}
            {replayed > 0 && <div>{scope.replayed(replayed)}</div>}
          </dd>
          <dt>{scope.open}</dt>
          <dd>
            {multi && opened.length > 0 ? opened.map((m) => <div key={m.key} data-testid="sent-scope-material" data-key={m.key}>{scope.material(m.key, m.title)}</div>) : itemTitle}
          </dd>
          {pages !== null && (kind === 'pdf' || pages.any) && (
            <>
              <dt>{scope.read}</dt>
              <dd data-testid="sent-scope-read">{pages.text}</dd>
            </>
          )}
          {heard !== null && (kind !== 'pdf' || heard.any) && (
            <>
              <dt>{scope.transcript}</dt>
              <dd data-testid="sent-scope-heard">{heard.text}</dd>
            </>
          )}
          {found.length > 0 && (
            <>
              <dt>{scope.found}</dt>
              <dd data-testid="sent-scope-found">{found.map((f) => <div key={f}>{f}</div>)}</dd>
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
