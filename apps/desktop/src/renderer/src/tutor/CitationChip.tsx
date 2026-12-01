import { useId, useRef } from 'react';
import { CircleHelp } from 'lucide-react';
import { Focusable, Link } from 'react-aria-components';
import { formatClock, type Cite, type MaterialKey } from '@learn/domain';
import { t } from '../strings';
import { Icon } from '../ui/Icon';
import { Tooltip } from '../ui/Tooltip';
import { MaterialBadge } from './MaterialBadge';
import { unreadParagraphTip } from './passageText';

const { cite } = t.tutor;

/**
 * What a cite chip can do (spec 7, 8.3): `go` — the page (or time) is verified and its revision is the document open in this tab, a press
 * goes there; `checking` — the answer is still coming and no tool of this turn has returned the page yet; `none` — the turn ended and
 * the page was not read (or is past the last page: `outside`); `lost` — verified, but the anchor or its revision is not this document's.
 */
export type CiteState = { kind: 'go'; onPress(): void } | { kind: 'checking' } | { kind: 'none'; outside: boolean; tip?: string } | { kind: 'lost' };

/**
 * A citation as a chip: a page's "42쪽" or a time's "18:20" (`.num` digits, the same shape, layer and states). A link that says "42쪽으로
 * 이동" ("18:20 지점으로 이동") in its tooltip and its description. Its name is the words it shows (label in name, WCAG 2.5.3 — a name
 * of "42쪽으로 이동" alone does not hold the word "42쪽"); the description is a hidden element, so reading the answer through does not
 * say it twice. The chips that cannot be pressed stay in the Tab order with their reason as the tooltip (a link that is disabled):
 * "확인 중" while the answer comes, "출처 없음" once it ended unverified, the page or time dimmed when its revision is gone. `current`: the
 * reader was sent here by this chip and still shows its page (a ring; a time chip has none, K28). A time chip needs `durationMs`, which
 * sets its clock's form (h:mm:ss from an hour) and its "길이 밖" tooltip. `testId`: the bubble's picture names its own time chip; `placement` 'top' keeps its tooltip off the question under it. `range`: a run of sentences shows its clocks ("0:00–0:10") and still goes to its first (the tooltip and `data-time` name that one).
 */
export function CitationChip({ cite: c, state, current = false, durationMs = 0, testId = 'cite-chip', placement, range, material }: { cite: Cite; state: CiteState; current?: boolean; range?: string; durationMs?: number; testId?: string; placement?: 'bottom' | 'top'; material?: { title: string } | null }) {
  const described = useId();
  const chipRef = useRef<HTMLSpanElement>(null);
  const time = c.kind === 'time';
  const n = c.kind === 'page' ? c.pageIndex + 1 : 0;
  const clock = c.kind === 'time' ? formatClock(c.atMs, durationMs) : '';
  const para = c.kind === 'page' && c.para !== null ? c.para + 1 : null;
  const label = time ? (range ?? clock) : para === null ? cite.page(n) : cite.para(n, para);
  const where = time ? { 'data-time': clock } : { 'data-page': n, 'data-para': para ?? undefined };
  const own = time ? cite.timeGo(clock) : para === null ? cite.go(n) : cite.paraGo(n, para);
  // In a session of several materials the chip carries its material's letter and its tooltip names the material (spec 6.9 L25).
  const go = material ? cite.inMaterial(c.key, material.title, own) : own;
  const badge = material ? <MaterialBadge k={c.key} /> : null;
  const body = time || para !== null ? <span className="num">{label}</span> : label;
  if (state.kind === 'go') {
    return (
      <>
        <Tooltip label={go} {...(placement ? { placement } : {})}>
          <Link
            className={current ? 'cite is-current' : 'cite'}
            aria-describedby={described}
            aria-label={material ? `${c.key} ${label}` : undefined}
            onPress={state.onPress}
            data-testid={testId}
            data-cite="go"
            data-key={c.key}
            {...where}
            data-current={current ? '' : undefined}
          >
            {badge}
            {body}
          </Link>
        </Tooltip>
        <span id={described} hidden>
          {go}
        </span>
      </>
    );
  }
  const none = state.kind === 'none' && state.tip !== undefined ? state.tip : time ? (state.kind === 'none' && state.outside && durationMs > 0 ? cite.timeOutsideTip(formatClock(durationMs, durationMs)) : cite.timeNoneTip(clock)) : state.kind === 'none' && state.outside ? cite.outsideTip(n) : c.kind === 'page' && c.para !== null ? unreadParagraphTip(n, c.para + 1) : cite.noneTip(n);
  const tip = state.kind === 'checking' ? cite.checkingTip : state.kind === 'lost' ? (time ? cite.timeLostTip : cite.lostTip) : none;
  return (
    <Tooltip label={tip} wrap={state.kind !== 'checking'} anchorRef={chipRef} {...(placement ? { placement } : {})}>
      <Focusable>
        <span
          ref={chipRef}
          className={state.kind === 'none' ? 'cite is-unverified' : state.kind === 'lost' ? 'cite is-disabled' : 'cite is-checking'}
          role="link"
          aria-disabled="true"
          tabIndex={0}
          data-testid={testId}
          data-cite={state.kind}
          data-key={c.key}
          {...where}
        >
          {state.kind === 'none' && <Icon icon={CircleHelp} size="xs" />}
          {state.kind === 'lost' && badge}
          {state.kind === 'none' ? cite.none : state.kind === 'checking' ? cite.checking : <span className={time || para !== null ? 'cite-label num' : 'cite-label'}>{label}</span>}
        </span>
      </Focusable>
    </Tooltip>
  );
}
