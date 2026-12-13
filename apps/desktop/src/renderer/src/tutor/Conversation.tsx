import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ArrowDown, CircleAlert } from 'lucide-react';
import type { MessageView } from '@learn/domain';
import { useCommands } from '../commands/CommandProvider';
import { useItem, useItemDetail } from '../data/queries';
import { useLearnEvent } from '../events';
import { t } from '../strings';
import { Button } from '../ui/Button';
import { useReader } from '../viewers/pdf/readerStore';
import { chipJump } from '../viewers/video/timeJump';
import { useReaderScope } from '../viewers/readerScope';
import { TutorBubble, UserBubble, type CiteTarget } from './Bubble';
import { answerCheck, knownPageCount, regroundBubble } from './failureCopy';
import { useDurationMs, useItemKind } from './material';
import { clockLengths } from './sessionMaterials';
import { FOLLOW_SLACK, nearBottom, nextFollow } from './follow';
import { createLogFocus } from './logFocus';
import { HOLD_FOLLOW } from './SentScope';
import { SessionHead, StickyName } from './SessionHead';
import { ringedChip, useTutorTab, type TurnNotice } from './tutorStore';
import { TurnFailure, TutorNotice } from './TurnFailure';
import { TutorSay } from './tutorSay';
import { useSessionThread } from './useSessionThread';

const { conversation: words } = t.tutor;

/** The answer to the question at `k`: the message after it, when it is the tutor's. */
const answerTo = (messages: readonly MessageView[], k: number): MessageView | null => (messages[k + 1]?.role === 'tutor' ? messages[k + 1]! : null);

/**
 * What a 원문 근거 요청's bubble says: the pages (or times) the answer before it cited without reading them, inside the material; while its
 * size is not known (no cite can be told past the end), and where none can be named, what the request is.
 */
function regroundWords(before: MessageView | undefined, target: CiteTarget): string {
  const check = before?.role === 'tutor' ? answerCheck(before) : null;
  // Each recording's times are named by its own length; a document session has no times to name.
  return (check === null ? null : regroundBubble(check, target.kind === 'pdf' && !target.multi ? undefined : target.lengths)) ?? t.tutor.scope.reground;
}

/** Where a failure before the answer stands: after the last message at or before its place (-1: before them all). */
const noticeIndex = (messages: readonly MessageView[], notice: TurnNotice): number => messages.reduce((at, m, k) => (m.seq <= notice.afterSeq ? k : at), -1);

/** A failure before the answer, where its turn would have been (spec 8.8): the question is back in the composer. */
export function BeforeNotice({ notice }: { notice: TurnNotice }) {
  return <TurnFailure code={notice.code} phase="before" agent={notice.agent} form={notice.reground === true ? 'noBody' : 'full'} />;
}

/** The session's thread could not be read (anything but its being gone): the notice in the column's place, and 다시 시도. */
function ThreadFailed({ retry }: { retry(): void }) {
  return (
    <div className="tutor-convo-failed">
      <TutorNotice icon={CircleAlert} tone="danger" title={t.tutor.failure.thread} testId="tutor-thread-failed">
        <div className="nt-actions">
          <Button size="small" onPress={retry} testId="tutor-thread-retry">
            {t.common.retry}
          </Button>
        </div>
      </TutorNotice>
    </div>
  );
}

/**
 * The pressed chip keeps its ring while the reader shows its page: once the reader is there, leaving the page (a scroll, another jump,
 * back or forward) ends it. A component of its own, drawing nothing: a page turned in the reader draws this again, not the column.
 */
function CurrentCiteWatch() {
  const page = useReader((s) => s.pdf?.pageNumber ?? null);
  const currentCite = useTutorTab((s) => s.currentCite);
  const setCurrentCite = useTutorTab((s) => s.setCurrentCite);
  useEffect(() => {
    if (currentCite === null || page === null) return;
    if (page - 1 === currentCite.pageIndex) {
      if (!currentCite.shown) setCurrentCite({ ...currentCite, shown: true });
    } else if (currentCite.shown) setCurrentCite(null);
  }, [page, currentCite, setCurrentCite]);
  return null;
}

/**
 * The conversation column (spec 8.2, 8.3): the session's head line, then the turns, in a log that is not a live region — it is
 * one Tab stop and scrolls with the arrows and PageUp/PageDown. While an answer comes the column keeps to its bottom, unless the user
 * scrolled up: then 최신으로 waits above the composer, and stays after the answer ended while there is unread text below. Scrolled
 * past the head line, the session's name is a row under the panel head, above the log. A hidden status says once that the answer came
 * or was stopped. A pressed chip is the current one while the reader shows its page. `visible`: the panel can be seen — a folded one
 * does not follow sizes.
 */
export function Conversation({ conversationId, visible }: { conversationId: string; visible: boolean }) {
  const { thread, live, failed, retry } = useSessionThread(conversationId);
  const notice = useTutorTab((s) => s.notice);
  const refused = useTutorTab((s) => s.retryRefused);
  const scope = useReaderScope();
  const revisionId = useItem(scope.id).data?.revisionId ?? null;
  // Until pdf.js has the document, the body index's page count (a whole index read every page); 0 while neither is known.
  const pageCount = knownPageCount(useReader((s) => s.pdf?.pagesCount ?? 0), useItemDetail(scope.id).data?.text);
  // The ringed chip's key alone: the chip's other changes (its page shown) and the reader's page do not draw the column again.
  // The callback alone (it keeps its identity): the whole env changes with every playback or streaming state, and the bubbles would draw again.
  const { openAt } = useCommands().env;
  const kind = useItemKind();
  const durationMs = useDurationMs();
  const ringed = useTutorTab((s) => ringedChip(s.currentCite, revisionId));
  const setCurrentCite = useTutorTab((s) => s.setCurrentCite);
  const materials = thread?.materials;
  const ownKey = useMemo(() => materials?.find((m) => m.itemId === scope.id)?.key ?? null, [materials, scope.id]);
  const titles = useMemo(() => new Map((materials ?? []).map((m) => [m.key, m.title] as const)), [materials]);
  const byKey = useMemo(() => new Map((materials ?? []).map((m) => [m.key, m] as const)), [materials]);
  const lengths = useMemo(() => clockLengths(materials ?? [], { key: ownKey, durationMs }), [materials, ownKey, durationMs]);
  const multi = (materials?.length ?? 0) >= 2;
  const target = useMemo<CiteTarget>(
    () => ({
      kind,
      revisionId,
      pageCount,
      durationMs,
      key: ownKey,
      titles,
      materials: materials ?? [],
      multi,
      lengths,
      material: (key) => byKey.get(key),
      // Another material's tab opens on this session and its reader goes to the place (spec 6.9 ③).
      goMaterial: (key, jump) => {
        const m = byKey.get(key);
        if (m?.itemId != null) openAt(m.itemId, jump, { conversationId });
      },
      // The sentence's start (K28), the way a 본문 일치 row goes (openAt): a chip pressed before the player is ready waits for it, the tab
      // of the item is shown, and a reader of another revision drops it. The playback state stays; the transcript follows again.
      goTime: (startMs, revision) => openAt(scope.id, chipJump(startMs, revision)),
      go: (pageIndex, key, revision, paragraph) => {
        setCurrentCite({ key, pageIndex, revisionId: revision, shown: false });
        const handle = scope.reader.getState().handle;
        handle?.jumpToPage(pageIndex + 1);
        // A paragraph is marked where its stored range maps onto the text layer; where it does not, the page's outline stands (no false mark).
        if (paragraph) void handle?.markParagraph(pageIndex, paragraph).then((mark) => (mark === 'unmapped' ? handle.flashPage(pageIndex) : undefined));
        else handle?.flashPage(pageIndex);
      },
      // A saved proposal's note or check question (spec 13.5): this tab's reader goes there once it can show it.
      jumpHere: (jump) => scope.reader.getState().setPendingJump(jump),
      // The page, as a cite goes there, and instead of the page's own outline the region's.
      goRegion: (pageIndex, key, revision, quad) => {
        setCurrentCite({ key, pageIndex, revisionId: revision, shown: false });
        const handle = scope.reader.getState().handle;
        handle?.jumpToPage(pageIndex + 1);
        if (quad === null) handle?.flashPage(pageIndex);
        else handle?.flashRegion(pageIndex, quad);
      },
      current: ringed,
    }),
    [kind, revisionId, pageCount, durationMs, ownKey, titles, materials, multi, lengths, byKey, conversationId, scope, setCurrentCite, ringed, openAt],
  );
  const streaming = live !== null || (thread?.messages.some((m) => m.role === 'tutor' && m.status === 'streaming') ?? false);

  const logRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const unread = useRef(false);
  const lastTop = useRef(0);
  const lastHeight = useRef(0);
  // The log's geometry as the last callback or scroll saw it: a resize is judged by where the log stood before it, not by the follow latch.
  // A list the user opened holds the bottom off until the next question or answer: the sticky name row it brings in resizes the log too.
  const listHeld = useRef(false);
  const geometry = useRef({ client: 0, height: 0, top: 0 });
  const streamingRef = useRef(streaming);
  streamingRef.current = streaming;
  // The answer ended: what its end adds (the foot, a notice, the sources) is part of it, so the bottom is kept for the two frames it takes.
  const noticeRef = useRef(false);
  noticeRef.current = notice !== null;
  const endSettling = useRef(false);
  // The end-settle window closes two frames after the column last changed size: each change while it is open starts the count again.
  const settleFrame = useRef(0);
  const armSettle = useCallback(() => {
    cancelAnimationFrame(settleFrame.current);
    settleFrame.current = requestAnimationFrame(() => {
      settleFrame.current = requestAnimationFrame(() => void (endSettling.current = false));
    });
  }, []);
  useEffect(() => () => cancelAnimationFrame(settleFrame.current), []);
  const wasStreaming = useRef(streaming);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const [latest, setLatest] = useState(false);
  const [stuck, setStuck] = useState(false);
  const stuckRef = useRef(false);
  // Owed the focus (a session row's click opened the folded panel and folded its sidebar): taken once the column is drawn and seen,
  // let go when the read fails or the panel is folded again first.
  const logFocus = useTutorTab((s) => s.logFocus);
  const setLogFocus = useTutorTab((s) => s.setLogFocus);
  const owedFocus = useRef(createLogFocus());
  const drawn = thread !== null;
  useEffect(() => {
    const step = owedFocus.current.step({ owed: logFocus, drawn, visible, failed });
    if (step === 'take') logRef.current?.focus({ preventScroll: true });
    if (step === 'take' || step === 'drop') setLogFocus(false);
  }, [logFocus, drawn, visible, failed, setLogFocus]);
  const stickyRef = useRef<HTMLDivElement>(null);
  const stickyHeight = useRef(0);

  /**
   * 최신으로 shows while the user is away from the bottom and an answer comes, or text came below that they have not seen. The name row
   * shows once the column is scrolled past its head line. `scrolled`: called from a scroll, which the frame being drawn already holds —
   * a row that comes or goes is drawn in that frame too, with its scroll make-up, or the text would jump by the row's height a frame
   * later (at the top the log cannot scroll to make up for it).
   */
  const settle = useCallback((scrolled = false) => {
    const el = logRef.current;
    if (!el) return;
    const head = headRef.current;
    const next = head !== null && el.scrollTop > head.offsetTop + head.offsetHeight;
    if (scrolled && next !== stuckRef.current) flushSync(() => setStuck(next));
    else setStuck(next);
    stuckRef.current = next;
    setLatest(!following.current && !nearBottom(el) && (streamingRef.current || unread.current));
  }, []);
  useEffect(() => {
    const el = logRef.current;
    if (!el) return;
    const hold = () => {
      following.current = nextFollow(following.current, 'scrolled-up');
      listHeld.current = true;
    };
    el.addEventListener(HOLD_FOLLOW, hold);
    return () => el.removeEventListener(HOLD_FOLLOW, hold);
  }, [thread !== null]);
  const toBottom = useCallback(() => {
    const el = logRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    lastTop.current = el.scrollTop;
    geometry.current = { client: el.clientHeight, height: el.scrollHeight, top: el.scrollTop };
  }, []);
  const onScroll = () => {
    const el = logRef.current;
    if (!el) return;
    if (nearBottom(el)) {
      following.current = nextFollow(following.current, 'reached-bottom');
      // Back at the bottom by hand: the next resize pins again.
      listHeld.current = false;
      unread.current = false;
    } else if (el.scrollTop < lastTop.current) following.current = nextFollow(following.current, 'scrolled-up');
    lastTop.current = el.scrollTop;
    // Against the box the resize callback last judged: a scroll event dispatched after the box changed again but before that change is
    // observed (the pin's own scroll, a frame into a live resize) would otherwise record the new box with the old place, and the resize
    // would look as if the log had already left its bottom.
    geometry.current = { client: geometry.current.client, height: el.scrollHeight, top: el.scrollTop };
    settle(true);
  };

  // The column's content or its own height changed: keep to the bottom while following, else count what came below as unread.
  const loaded = thread !== null;
  useLayoutEffect(() => {
    const el = logRef.current;
    const content = contentRef.current;
    if (!el || !content) return;
    const watch = new ResizeObserver((entries) => {
      if (!visibleRef.current) return;
      if (endSettling.current) armSettle();
      // The log's own box changed (a panel or window width or height change) while it stood at its bottom (judged by the geometry before the
      // resize: a stale scroll event may have cleared the follow latch): it stays there, a stream or not.
      const before = geometry.current;
      const resized = entries.some((entry) => entry.target === el) && !listHeld.current && before.height - before.top - before.client <= FOLLOW_SLACK;
      geometry.current = { client: el.clientHeight, height: el.scrollHeight, top: el.scrollTop };
      const grew = el.scrollHeight > lastHeight.current;
      lastHeight.current = el.scrollHeight;
      following.current = nextFollow(following.current, 'append');
      // While an answer arrives (for the frames its end settles in, and while a failure's notice stands at the end: its command
      // arrives after it), and when the log itself was resized: a list the user opens grows the column's content only, and keeping the
      // bottom then would push the list and its toggle out of view (it holds the follow as it opens).
      if (resized || (following.current && (streamingRef.current || endSettling.current || noticeRef.current))) toBottom();
      // What the answer wrote below, not a list opened above, is unread.
      else if (grew && streamingRef.current) unread.current = true;
      // Not flushed: the observer runs after layout and before paint, and a commit forced inside it resizes what it watches (the
      // "ResizeObserver loop" error). The row's make-up comes in the commit that adds it; a scroll that crosses the head line is the
      // scroll handler's, which flushes.
      settle();
    });
    watch.observe(el);
    watch.observe(content);
    return () => watch.disconnect();
  }, [loaded, toBottom, settle, armSettle]);

  // Another session, or a new question asked: the column starts at its bottom, following.
  const questions = thread?.messages.filter((m) => m.role === 'user').length ?? 0;
  useLayoutEffect(() => {
    following.current = true;
    listHeld.current = false;
    unread.current = false;
    if (visibleRef.current) toBottom();
    settle();
  }, [conversationId, questions, loaded, toBottom, settle]);
  // A failure before its answer, standing in that turn's place: no question row is written, so nothing else brings it into view from a
  // column scrolled up. It is new content at the end, as a question is; a notice that goes away is none.
  useLayoutEffect(() => {
    if (notice === null) return;
    following.current = true;
    unread.current = false;
    if (visibleRef.current) toBottom();
    settle();
  }, [notice, toBottom, settle]);
  // Shown again after the panel was folded: back to the bottom if it was following (sizes were not followed meanwhile).
  useLayoutEffect(() => {
    if (!visible) return;
    if (following.current) toBottom();
    settle();
  }, [visible, toBottom, settle]);
  useEffect(() => {
    if (streaming) listHeld.current = false;
    settle();
  }, [streaming, settle]);
  useLayoutEffect(() => {
    if (wasStreaming.current && !streaming) {
      endSettling.current = true;
      if (following.current && visibleRef.current) toBottom();
      armSettle();
    }
    wasStreaming.current = streaming;
  }, [streaming, toBottom, armSettle]);
  // The name's row takes its height from the top of the log: the log scrolls by that much too, so the text in view stays where it was.
  useLayoutEffect(() => {
    const el = logRef.current;
    if (!el) return;
    if (stuck) {
      stickyHeight.current = stickyRef.current?.offsetHeight ?? 0;
      el.scrollTop += stickyHeight.current;
    } else if (stickyHeight.current > 0) {
      el.scrollTop -= stickyHeight.current;
      stickyHeight.current = 0;
    }
    lastTop.current = el.scrollTop;
  }, [stuck]);

  const toLatest = () => {
    const hadFocus = document.activeElement instanceof HTMLElement && document.activeElement.closest('.tutor-latest-row') !== null;
    following.current = nextFollow(following.current, 'pressed-latest');
    unread.current = false;
    toBottom();
    settle();
    // The button goes with the press: the focus stays in the column it brought down.
    if (hadFocus) logRef.current?.focus();
  };

  const [said, setSaid] = useState('');
  // What a part of the column says through the same region (TutorSay — a decided card's line); an alternating tail lets the same words be said twice.
  const flip = useRef(false);
  const say = useCallback((text: string) => setSaid(text + ((flip.current = !flip.current) ? '' : '\u00a0')), []);
  useLearnEvent('tutor:turn', (e) => {
    if (e.conversationId !== conversationId) return;
    if (e.kind === 'done') setSaid(e.status === 'stopped' ? words.stopped : words.received);
    else if (e.kind === 'text' || e.kind === 'tool') setSaid((s) => (s === '' ? s : ''));
  });

  if (thread === null) {
    return (
      <div className="tutor-convo" data-testid="tutor-conversation" data-conversation-id={conversationId}>
        <CurrentCiteWatch />
        {failed && <ThreadFailed retry={retry} />}
      </div>
    );
  }
  const { messages, session, item } = thread;
  const at = notice === null ? null : noticeIndex(messages, notice);
  const before = notice === null ? null : <BeforeNotice notice={notice} />;
  return (
    <TutorSay.Provider value={say}>
      <div className="tutor-convo" data-testid="tutor-conversation" data-conversation-id={conversationId} data-drawn="" data-streaming={streaming ? '' : undefined}>
        <CurrentCiteWatch />
        <StickyName title={session.title} shown={stuck} ref={stickyRef} />
        <div ref={logRef} className="tutor-log" role="log" aria-label={words.label} aria-live="off" tabIndex={0} onScroll={onScroll} data-testid="tutor-log">
          <div ref={contentRef} className="tutor-log-content">
            <SessionHead ref={headRef} session={session} />
            {at === -1 && before}
            {messages.map((m, k) => (
              <Fragment key={m.id}>
                {m.role === 'user' ? (
                  <UserBubble
                    message={m}
                    answer={answerTo(messages, k)}
                    itemTitle={item.title}
                    agent={session.agent}
                    target={target}
                    shown={m.kind === 'reground' ? regroundWords(messages[k - 1], target) : undefined}
                  />
                ) : (
                  <TutorBubble
                    message={m}
                    live={live?.tutorMessageId === m.id ? live : null}
                    mixed={session.mixedAgents}
                    target={target}
                    agent={session.agent}
                    conversationId={conversationId}
                    last={k === messages.length - 1}
                    refused={refused?.messageId === m.id ? refused.code : null}
                  />
                )}
                {k === at && before}
              </Fragment>
            ))}
          </div>
        </div>
        {latest && (
          <div className="tutor-latest-row">
            <Button size="small" icon={ArrowDown} onPress={toLatest} testId="tutor-latest">
              {words.latest}
            </Button>
          </div>
        )}
        <span className="visually-hidden" role="status" data-testid="tutor-said">
          {said}
        </span>
      </div>
    </TutorSay.Provider>
  );
}
