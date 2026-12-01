import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { TUTOR_LIMITS, type AgentId, type ErrorCode } from '@learn/domain';
import { useReaderScope } from '../viewers/readerScope';
import type { BasketPassage, BasketRefusal } from './basketStore';
import type { LiveTurn } from './useSessionThread';

/**
 * Where a tab's session is kept while the window lives, so a reload of the window (spec 12: "새로 고침") shows it again: this window's
 * sessionStorage, which a new window — a new run — does not have (a new run starts on a new empty session).
 */
const KEPT = 'learn.tutor.session.';
const storage = (): Storage | null => {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
};
function keptSession(tabId: string): string | null {
  if (tabId === '') return null;
  try {
    return storage()?.getItem(KEPT + tabId) ?? null;
  } catch {
    return null;
  }
}
function keepSession(tabId: string, conversationId: string | null): void {
  if (tabId === '') return;
  try {
    if (conversationId === null) storage()?.removeItem(KEPT + tabId);
    else storage()?.setItem(KEPT + tabId, conversationId);
  } catch {
    // A refused storage only loses the session at a reload; the tab keeps it in memory.
  }
}
/** The blob: addresses of the pictures a sent turn carries, by the number of their passages. */
const picturesOf = (turn: Pick<SentTurn, 'passages'>): string[] => turn.passages.flatMap((p) => (p.kind === 'frame' ? [p.frame.url] : []));

/**
 * The address the bubble of question `messageId` draws while the tab's turn for it is sent (spec 9.8: nothing is read for a turn just
 * sent). Once its answer is stored the turn goes, and the picture with it: the bubble reads the stored one (sessions:image).
 * `ordinal`: the passage's 0-based number in the question, as sessions:image counts it; only a passage of the turn that is a picture has
 * one. Without it, the question's first picture.
 */
export const sentFrameUrl = (tab: Pick<TutorTabStore, 'sent'>, messageId: string, ordinal?: number): string | null => {
  const turn = tab.sent;
  if (turn === null || turn.userMessageId !== messageId) return null;
  if (ordinal === undefined) return picturesOf(turn)[0] ?? null;
  const p = turn.passages[ordinal];
  return p?.kind === 'frame' ? p.frame.url : null;
};

/** A sent turn's pictures let go (its answer is stored, or its tab is gone): the turn's addresses are the window's to revoke, unless the basket took the passages back. */
export function letGoOfSentPictures(turn: Pick<SentTurn, 'passages'> | null): void {
  if (turn !== null) for (const url of picturesOf(turn)) URL.revokeObjectURL(url);
}

/** The tab closed (or its item is gone): the session it showed is not its any more, and the pictures of the turn it sent are let go. */
export const forgetTutorTab = (tabId: string, tab?: Pick<TutorTabStore, 'sent'>): void => {
  keepSession(tabId, null);
  if (tab !== undefined) letGoOfSentPictures(tab.sent);
};

/** Where a session's draft is kept in its tab: under the session, or for a new empty one under its item. */
export const draftKey = (conversationId: string | null, itemId: string): string => conversationId ?? `new:${itemId}`;

/**
 * A question sent while another session's answer still came (tutor:ask's { busyWith }; one agent process at a time): it is sent once
 * that answer ends.
 */
export interface WaitingQuestion {
  text: string;
  busyWith: { conversationId: string; messageId: string };
  /** That answer's end notice came while this tab's status read was out: the read's caller sends the question, whatever it read. */
  ended?: true;
}

/**
 * A turn that failed before its answer, or a send main refused (spec 8.8): its notice stands in the thread after the message `afterSeq`
 * (0: before any), where the turn would have been. `agent`: whose turn it was. `reground`: a 원문 근거 요청, which left nothing to give
 * back to the composer.
 */
export interface TurnNotice {
  code: ErrorCode;
  afterSeq: number;
  agent: AgentId;
  reground?: true;
}

/**
 * A turn this tab sent whose answer has not ended: a question from its composer (`from`, the session it was asked in — null for a new
 * one — with its text and its passages, given back if the answer fails before it begins) or a 원문 근거 요청.
 */
export interface SentTurn {
  kind: 'question' | 'reground';
  tutorMessageId: string;
  conversationId: string;
  from: string | null;
  text: string;
  /** What the basket gave it, in the order the user attached them: given back with the text if the answer fails before it begins; its bubble draws the pictures until the answer is stored. */
  passages: BasketPassage[];
  /** The pending materials a new session's first question carried, given back with it if the answer fails before it begins. */
  materials?: readonly string[];
  /** The question's message (null for a 원문 근거 요청, or a send main refused). */
  userMessageId: string | null;
  afterSeq: number;
  agent: AgentId;
}

/** A failure for the hidden alert to say once; `at` makes every one a new alert, the same words again too. */
export interface FailureAlert {
  code: ErrorCode | 'INTERRUPTED';
  phase: 'before' | 'during';
  agent: AgentId;
  at: number;
}

/**
 * What one reader tab's tutor panel keeps while the tab is open: in memory, but for the session it shows, which also
 * survives a reload of the window. 나중에 is not one of them: it is the run's (tutorRun.ts).
 */
export interface TutorTabStore {
  /** The session this tab's tutor shows; null is a new empty session. */
  conversationId: string | null;
  /** Another session (null: a new empty one): the live answer of the one before goes with it, and a question that waited is let go. */
  setConversation(id: string | null): void;
  /** 에이전트 고르기…: the chooser shows although an agent is chosen, until one is started or the tab closes. */
  choosing: boolean;
  setChoosing(on: boolean): void;
  /** The answer of this tab's session still coming, as the window hears it (tutor:turn); null once the stored thread has it. */
  live: LiveTurn | null;
  setLive(live: LiveTurn | null): void;
  /**
   * The chip the reader was sent to by a press, ringed while the reader shows its page: `key` names the chip (its message and its
   * place there), `shown` turns true once the reader is on the page, and the ring goes when the reader leaves it afterwards.
   */
  currentCite: CurrentCite | null;
  setCurrentCite(c: CurrentCite | null): void;
  /**
   * What the composer holds for each session of the tab, by draftKey: kept while the tab is open, across tabs, modes and
   * sessions, in memory only — a reload or a new run starts without them.
   */
  drafts: Record<string, string>;
  /** An empty text removes the draft. */
  setDraft(key: string, text: string): void;
  /** The question that waits for another session's answer; its text stays in the composer, read only, until then. */
  waiting: WaitingQuestion | null;
  setWaiting(w: WaitingQuestion | null): void;
  /** Counts the captures that failed: the composer says so in one line for 3 s (each failure is a new one). */
  frameFailed: number;
  failFrame(): void;
  /** The same for a region that could not be drawn (spec 4.3). */
  regionFailed: number;
  failRegion(): void;
  /** The last passage the basket would not take, and why: the composer says so in one line for 3 s (each refusal is a new one). */
  refused: { why: BasketRefusal; at: number } | null;
  refuse(why: BasketRefusal): void;
  /**
   * The answers of this tab's sessions that failed before any answer (their rows may be gone): the newest few, so a question whose
   * failure notice came before tutor:ask's own answer does not start a live answer that nothing would end.
   */
  droppedAnswers: ReadonlyArray<{ messageId: string; code: ErrorCode }>;
  noteDropped(messageId: string, code: ErrorCode): void;
  /** A failure before the answer, or a send main refused: a state of the panel, not a row — until the next send or another session. */
  notice: TurnNotice | null;
  setNotice(n: TurnNotice | null): void;
  /** A resend main refused (nothing changed): the failed answer's notice says that code, until the next send or another session. */
  retryRefused: { messageId: string; code: ErrorCode } | null;
  setRetryRefused(r: { messageId: string; code: ErrorCode } | null): void;
  /**
   * The materials a new empty session waits with, besides the tab's own (spec 5.2 L16: a session has no row before its first question):
   * item ids in the order they were picked, four at most, once each. They go with the first question; another session shown lets them go.
   */
  pendingMaterials: string[];
  setPendingMaterials(ids: readonly string[]): void;
  /** Whether the `@` picker is to be shown over the composer (spec 5.1): the palette's 자료 더하기… and the composer's button open it; the picker closes it. */
  pickerOpen: boolean;
  setPickerOpen(open: boolean): void;
  /** The turn this tab sent whose answer has not ended (what a failure before it gives back); another session keeps it. */
  sent: SentTurn | null;
  setSent(s: SentTurn | null): void;
  /** The last failure this tab is to say, for the hidden alert; another session ends it. */
  alert: FailureAlert | null;
  say(a: Omit<FailureAlert, 'at'>): void;
  /** Counts the asks for the composer's focus, its caret at the end of the text (a question given back). */
  composerFocus: number;
  focusComposer(): void;
  /**
   * The conversation column is owed the focus once it is drawn and can be seen: a session row's click that opened the folded panel
   * and folded the sidebar holding the row. Another session cancels it.
   */
  logFocus: boolean;
  setLogFocus(on: boolean): void;
}

/** The materials a new session can wait with: the tab's own is the fifth of five (TUTOR_LIMITS.materialsPerSession). */
const MAX_PENDING_MATERIALS = TUTOR_LIMITS.materialsPerSession - 1;

/** How many dropped answers a tab remembers: only a question still on its way can meet one. */
const DROPPED_KEPT = 8;

export interface CurrentCite {
  key: string;
  pageIndex: number;
  /** The revision of the document the chip sent the reader to: the ring is drawn only while the tab shows that revision. */
  revisionId: string | null;
  shown: boolean;
}

/** The current chip a page jump from another tab's chip stands for: its key and revision, the page it goes to, not yet shown (the watch marks it once the reader is there). */
export function currentCiteOfJump(jump: { pageIndex: number; ring?: { key: string; revisionId: string | null } }): CurrentCite | null {
  return jump.ring === undefined ? null : { key: jump.ring.key, pageIndex: jump.pageIndex, revisionId: jump.ring.revisionId, shown: false };
}

/** The chip to ring: the current one, while the tab's document is the revision it sent the reader to. */
export function ringedChip(current: CurrentCite | null, revisionId: string | null): string | null {
  return current !== null && revisionId !== null && current.revisionId === revisionId ? current.key : null;
}

/** `tabId`: the tab's item id, under which its session is kept for a reload ('' keeps nothing). */
export function createTutorTabStore(tabId = ''): StoreApi<TutorTabStore> {
  return createStore<TutorTabStore>()((set, get) => ({
    conversationId: keptSession(tabId),
    setConversation: (conversationId) => {
      if (get().conversationId === conversationId) return;
      keepSession(tabId, conversationId);
      // The pending materials belong to the new empty session: another session shown lets them go.
      set({ conversationId, live: null, currentCite: null, waiting: null, notice: null, retryRefused: null, alert: null, logFocus: false, pickerOpen: false, ...(conversationId === null ? {} : { pendingMaterials: [] }) });
    },
    choosing: false,
    setChoosing: (choosing) => set({ choosing }),
    live: null,
    setLive: (live) => set({ live }),
    currentCite: null,
    setCurrentCite: (currentCite) => set({ currentCite }),
    drafts: {},
    setDraft: (key, text) =>
      set(({ drafts }) => {
        if ((drafts[key] ?? '') === text) return {};
        const { [key]: _gone, ...rest } = drafts;
        return { drafts: text === '' ? rest : { ...rest, [key]: text } };
      }),
    waiting: null,
    setWaiting: (waiting) => set({ waiting }),
    frameFailed: 0,
    failFrame: () => set(({ frameFailed }) => ({ frameFailed: frameFailed + 1 })),
    regionFailed: 0,
    failRegion: () => set(({ regionFailed }) => ({ regionFailed: regionFailed + 1 })),
    refused: null,
    refuse: (why) => set(({ refused }) => ({ refused: { why, at: (refused?.at ?? 0) + 1 } })),
    droppedAnswers: [],
    noteDropped: (messageId, code) =>
      set(({ droppedAnswers }) => ({ droppedAnswers: [...droppedAnswers.filter((d) => d.messageId !== messageId), { messageId, code }].slice(-DROPPED_KEPT) })),
    notice: null,
    setNotice: (notice) => set({ notice }),
    retryRefused: null,
    setRetryRefused: (retryRefused) => set({ retryRefused }),
    pendingMaterials: [],
    setPendingMaterials: (ids) => set({ pendingMaterials: [...new Set(ids)].slice(0, MAX_PENDING_MATERIALS) }),
    pickerOpen: false,
    setPickerOpen: (pickerOpen) => set((s) => (s.pickerOpen === pickerOpen ? s : { pickerOpen })),
    sent: null,
    setSent: (sent) => set({ sent }),
    alert: null,
    say: (a) => set(({ alert }) => ({ alert: { ...a, at: (alert?.at ?? 0) + 1 } })),
    composerFocus: 0,
    focusComposer: () => set(({ composerFocus }) => ({ composerFocus: composerFocus + 1 })),
    logFocus: false,
    setLogFocus: (logFocus) => set({ logFocus }),
  }));
}

/** The tutor store of the reader around the component; outside any reader, the active tab's. */
export const useTutorTab = <T,>(select: (s: TutorTabStore) => T): T => useStore(useReaderScope().tutor, select);
