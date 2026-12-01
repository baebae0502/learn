import { formatClock, regroundTargets, storedCiteKey, type AgentId, type BodyTextState, type Cite, type CitationCheck, type ErrorCode, type MaterialKey, type MessageStatus, type MessageView, type SessionMaterialState, type UnverifiedCite } from '@learn/domain';
import { t } from '../strings';
import { unreadParagraphTip } from './passageText';

const { failure: words } = t.tutor;

/** What a failed turn shows (spec 8.8, 13): its title, its sentence, its buttons, and the login command when it is the login's. */
export interface FailureView {
  title: string;
  body: string;
  actions: Array<'resend' | 'copy-login' | 'choose-agent'>;
  command: string | null;
}

/** `INTERRUPTED`: an answer Learn's quit or crash cut off (stopReason 'interrupted', no error code). */
export type FailureCode = ErrorCode | 'INTERRUPTED';

/**
 * The words and buttons of a failed turn. `before`: no answer began — the question went back to the composer (↩ sends it again).
 * `during`: the answer row stays failed, with 다시 보내기 — after the part that came, after Learn's quit or crash, after a resend that
 * could not go or whose turn failed before its answer (that code's fact, never the composer). `loginCommand`: the Learn-only login as the
 * agents report has it (the chooser's own), shown only on the login's failure.
 */
export function failureCopy(f: { code: FailureCode; phase: 'before' | 'during'; agent: AgentId; loginCommand: string | null }): FailureView {
  const name = t.tutor.agentName(f.agent);
  const view = (title: string, body: string, actions: FailureView['actions'] = []): FailureView => ({ title, body, actions, command: actions.includes('copy-login') ? f.loginCommand : null });
  if (f.phase === 'before') {
    switch (f.code) {
      case 'OFFLINE':
        return view(words.offline, words.offlineBody);
      case 'AGENT_LOGIN':
        return view(words.login(name), words.loginBody, ['copy-login']);
      case 'AGENT_NOT_READY':
        return view(words.notReady(name), words.chooseBody, ['choose-agent']);
      case 'AGENT_START_FAILED':
        return view(words.startFailed(name), words.chooseBody, ['choose-agent']);
      case 'AGENT_TIMEOUT':
        return view(words.timeout(name), words.againBody);
      case 'AGENT_BUSY':
        return view(words.busy, words.notResent.busy);
      case 'AGENT_EXITED':
      case 'AGENT_PROTOCOL':
      case 'AGENT_LOCKDOWN':
        return view(words.stoppedBefore(name), words.againBody);
      default:
        // Main refused it for a reason of its own (an item trashed from another tab, say): no agent ran.
        return view(words.notSent, words.againBody);
    }
  }
  switch (f.code) {
    case 'AGENT_EXITED':
    case 'AGENT_PROTOCOL':
      return view(words.stoppedDuring(name), words.stoppedDuringBody, ['resend']);
    case 'AGENT_TIMEOUT':
      return view(words.timeoutDuring(name), words.timeoutDuringBody, ['resend']);
    case 'AGENT_LOCKDOWN':
      return view(words.lockdown, words.lockdownBody(name), ['choose-agent']);
    case 'INTERRUPTED':
      return view(words.interrupted, words.resendBody, ['resend']);
    case 'OFFLINE':
      return view(words.offline, words.notResent.offline, ['resend']);
    case 'AGENT_LOGIN':
      return view(words.login(name), words.notResent.login, ['copy-login', 'resend']);
    case 'AGENT_NOT_READY':
      return view(words.notReady(name), words.notResent.choose, ['choose-agent', 'resend']);
    case 'AGENT_START_FAILED':
      return view(words.startFailed(name), words.notResent.choose, ['choose-agent', 'resend']);
    case 'AGENT_BUSY':
      return view(words.busy, words.notResent.busy, ['resend']);
    default:
      return view(words.stoppedDuring(name), words.resendBody, ['resend']);
  }
}

/** The icon's colour: a warning for what the user can set right (the network, the login, the agent's state, another answer), danger else. */
export function failureTone(code: FailureCode): 'warning' | 'danger' {
  return code === 'OFFLINE' || code === 'AGENT_LOGIN' || code === 'AGENT_NOT_READY' || code === 'AGENT_BUSY' ? 'warning' : 'danger';
}

type Unverified = Pick<CitationCheck, 'unverified'>;

/** The unverified entry of a cite an answer made (the chip's reason), by what it cites; undefined for a verified cite or while main has not told. */
export const unverifiedOf = (list: readonly UnverifiedCite[] | null, cite: Cite): UnverifiedCite | undefined => {
  const key = storedCiteKey(cite);
  return list?.find((u) => storedCiteKey(u.cite) === key);
};

/**
 * The tooltip of a chip that is "출처 없음" (spec 14), by why main judged it so: the paragraph (or page, or time) not read in the answer, a
 * paragraph past the page's count or on a page not divided yet, a letter the session has not, a material taken out of it, in the trash or
 * deleted (`state` of that material — main folds the three into 'removed', the thread's materials tell which). `durationMs`: the cited
 * recording's length, which sets how its clock is written.
 */
export function unverifiedTip(u: Pick<UnverifiedCite, 'cite' | 'outside' | 'detail'>, o: { state?: SessionMaterialState; durationMs?: number }): string {
  const c = u.cite;
  const words = t.tutor.cite;
  switch (u.outside) {
    case 'key':
      return words.keyMissingTip(c.key);
    case 'removed':
      return o.state === 'trashed' ? words.keyTrashedTip(c.key) : o.state === 'purged' ? words.keyPurgedTip(c.key) : words.keyRemovedTip(c.key);
    case 'para':
      return c.kind === 'page' ? (u.detail === null ? words.paraNoMarksTip(c.pageIndex + 1) : words.paraOutsideTip(c.pageIndex + 1, u.detail)) : words.timeNoneTip(formatClock(c.atMs, o.durationMs ?? 0));
    case 'length':
      if (c.kind === 'page') return words.outsideTip(c.pageIndex + 1);
      return u.detail === null ? words.timeNoneTip(formatClock(c.atMs, o.durationMs ?? 0)) : words.timeOutsideTip(formatClock(u.detail, u.detail));
    case false:
      return c.kind === 'time' ? words.timeNoneTip(formatClock(c.atMs, o.durationMs ?? 0)) : c.para === null ? words.noneTip(c.pageIndex + 1) : unreadParagraphTip(c.pageIndex + 1, c.para + 1);
  }
}

/** The reground button: a finished answer with unverified pages or times inside the material. */
export function canReground(status: MessageStatus, check: Unverified): boolean {
  return (status === 'complete' || status === 'stopped') && regroundTargets(check).length > 0;
}

/**
 * The reground turn's bubble (spec 6.10, 14): the places its answer is to read first, as the answer before it left them unverified inside
 * its materials; null for none. Pages alone and times alone keep T1a's and M8b's words; paragraphs, or pages and times together, are
 * listed pages, then paragraphs, then each recording's times, joined by ", " — a letter stands before each place when the answer cited more
 * than A. A clock takes no particle: how a clock reads decides it (spec 14). `durations`: a recording's length by its material (a number is
 * A's); without it the times are not named (a document session). A recording of unknown length writes its time by its own size.
 */
export function regroundBubble(check: Unverified, durations?: number | ReadonlyMap<MaterialKey, number>): string | null {
  const lengths = durations === undefined ? null : typeof durations === 'number' ? new Map<MaterialKey, number>([['A', durations]]) : durations;
  const targets = regroundTargets(check).filter((c) => c.kind === 'page' || lengths !== null);
  if (targets.length === 0) return null;
  const pages = targets.flatMap((c) => (c.kind === 'page' && c.para === null ? [c] : []));
  const paras = targets.flatMap((c) => (c.kind === 'page' && c.para !== null ? [{ ...c, para: c.para }] : []));
  const times = targets.flatMap((c) => (c.kind === 'time' ? [c] : []));
  const keys = new Set(targets.map((c) => c.key));
  const keyed = keys.size >= 2 || !keys.has('A');
  if (!keyed && paras.length === 0 && (times.length === 0 || pages.length === 0)) {
    const [first, ...more] = pages.map((c) => c.pageIndex + 1);
    if (first !== undefined) return t.tutor.unverified.ask(first, ...more);
    const [firstTime, ...moreTimes] = times.map((c) => formatClock(c.atMs, lengths?.get(c.key) ?? c.atMs));
    return firstTime === undefined ? null : t.tutor.unverified.askTimes(firstTime, ...moreTimes);
  }
  const words = t.tutor.unverified;
  const named = (key: MaterialKey, place: string): string => (keyed ? words.placeKeyed(key, place) : place);
  const clocks = [...new Set(times.map((c) => c.key))].map((key) => {
    const [first, ...more] = times.filter((c) => c.key === key).map((c) => formatClock(c.atMs, lengths?.get(key) ?? c.atMs));
    return named(key, words.placeTimes(first!, ...more));
  });
  const [first, ...more] = [
    ...pages.map((c) => named(c.key, words.placePage(c.pageIndex + 1))),
    ...paras.map((c) => named(c.key, words.placePara(c.pageIndex + 1, c.para + 1))),
    ...clocks,
  ];
  return words.askPlaces(first!, ...more);
}

/**
 * The page count an answer's cites are checked against: the reader's once pdf.js has the document; before that the body index's, when it
 * read every page; 0 while neither is known.
 */
export function knownPageCount(readerPages: number, text: BodyTextState | null | undefined): number {
  if (readerPages > 0) return readerPages;
  if (text?.state === 'empty' || (text?.state === 'done' && !text.truncated)) return text.pages;
  return 0;
}

/**
 * An answer's cites that no stored source holds, as main judged them against the session's materials as they are (P-12): the renderer
 * only reads them. Null while the answer comes or main has not told (no notice, no "checking").
 */
export function answerCheck(answer: Pick<MessageView, 'unverified'>): Unverified | null {
  return answer.unverified === null ? null : { unverified: answer.unverified };
}

/**
 * How a finished answer's unverified notice is drawn: in full with 원문 근거로 다시 묻기 when the button can go (the thread's last answer —
 * the asked-again turn goes at the end — with a place inside a material not read); its title alone otherwise; none when every cite was
 * read, while the page count is not known, while the answer comes, and under a failed answer (its failure stands alone, its 출처 없음
 * chips mark the pages). The thread's last answer whose cites are all outside — a material the session does not hold or took out, a
 * paragraph the page has not, or, for a time material, times past its end — has the title and that cause, no button ('outside').
 */
export function unverifiedForm(status: MessageStatus, check: Unverified | null, last: boolean, time = false): 'none' | 'title' | 'full' | 'outside' {
  if (status === 'streaming' || status === 'failed' || check === null || check.unverified.length === 0) return 'none';
  if (!last) return 'title';
  if (canReground(status, check)) return 'full';
  const ofSession = check.unverified.some((u) => u.outside === 'key' || u.outside === 'removed' || u.outside === 'para');
  return time || ofSession ? 'outside' : 'title';
}

/**
 * The words under the notice's title (spec 14): with every cite outside, the cause — M8b's with the recording's length when all of them
 * are past the end of one recording, else that nothing the tutor pointed at is in this session; otherwise what the button does, in
 * T1a's words for pages alone, M8b's for times alone, and the general ones for the rest.
 */
export function unverifiedBody(check: Unverified, form: 'title' | 'full' | 'outside'): string {
  const words = t.tutor.unverified;
  const all = check.unverified;
  if (form === 'outside') {
    const ends = new Set(all.flatMap((u) => (u.cite.kind === 'time' && u.outside === 'length' && u.detail !== null ? [`${u.cite.key}:${u.detail}`] : [])));
    const [only, ...others] = ends;
    return all.every((u) => u.cite.kind === 'time' && u.outside === 'length') && only !== undefined && others.length === 0
      ? words.outsideTime(formatClock(Number(only.split(':')[1]), Number(only.split(':')[1])))
      : words.outsideAll;
  }
  const inside = regroundTargets(check);
  const places = inside.length > 0 ? inside : all.map((u) => u.cite);
  if (places.every((c) => c.kind === 'page' && c.para === null)) return words.body;
  if (places.every((c) => c.kind === 'time')) return words.bodyTime;
  return words.bodyMixed;
}

