import { savedThenDeleted, type Cite, type ProposalView, type SessionMaterialState, type SessionThread, type SourceChip } from '@learn/domain';
import { t } from '../strings';
import type { PendingJump } from '../viewers/pdf/readerStore';

const { proposal: words } = t.tutor;

/** The proposal's place as a cite of its material's key: a page (and its paragraph) or a time — what its chip shows. */
export function proposalCite(v: ProposalView): Cite {
  return v.place.kind === 'page' ? { key: v.key, kind: 'page', pageIndex: v.place.pageIndex, para: v.place.para } : { key: v.key, kind: 'time', atMs: v.place.atMs };
}

/**
 * The place as a stored source, for the chip's press (pageSourceState, timeSourceState): the paragraph's range from the place, a time's cue start
 * (where a time chip seeks to).
 */
export function proposalSource(v: ProposalView): SourceChip {
  const page = v.place.kind === 'page' ? v.place : null;
  const time = v.place.kind === 'time' ? v.place : null;
  return {
    key: v.key, para: page?.para ?? null, paragraph: page?.paragraph ?? null, pageIndex: page?.pageIndex ?? null, atMs: time?.atMs ?? null, startMs: time?.startMs ?? null,
    frame: false, label: v.label, anchorId: v.anchorId, revisionId: v.revisionId, quote: null,
  };
}

/** The card's group name (spec 13.5): "노트 제안 · 42쪽 ¶3", "확인 문제 제안 · 18:20"; in a session of several materials the place carries its letter. */
export function cardName(v: ProposalView, o: { multi?: boolean } = {}): string {
  return words.name(v.kind === 'note' ? words.note : words.check, o.multi === true ? `${v.key} ${v.label}` : v.label);
}

/** What stands for a proposal under its answer: the card while it waits, else one line (spec 13.5 상태 줄). */
export type CardLine =
  | { kind: 'card' }
  | { kind: 'accepted'; text: string; label: string; jump: PendingJump }
  | { kind: 'removed'; text: string }
  | { kind: 'dismissed' };

/**
 * The line of a decided proposal: accepted — its words and its place, and where its chip goes (the note or time memo it made, or its check question);
 * accepted but what it made is gone since (deleted, or its row swept) — that it was deleted, a time memo saying "노트" as a note does; dismissed.
 */
export function cardLine(v: ProposalView): CardLine {
  if (v.state === 'pending') return { kind: 'card' };
  if (v.state === 'dismissed') return { kind: 'dismissed' };
  // (A result of null is savedThenDeleted's too; said again for the narrowing below.)
  if (savedThenDeleted(v) || v.result === null) return { kind: 'removed', text: v.kind === 'note' ? words.removedNote : words.removedCheck };
  if (v.result.kind === 'card') return { kind: 'accepted', text: words.acceptedCheck, label: v.label, jump: { kind: 'card', cardId: v.result.id } };
  return { kind: 'accepted', text: v.place.kind === 'time' ? words.acceptedMemo : words.acceptedNote, label: v.label, jump: { kind: 'annotation', annotationId: v.result.id } };
}

/** What a decided card's line says aloud (the tutor's polite region): its words with the place the chip shows; a card says nothing. */
export const lineSaid = (line: CardLine): string | null =>
  line.kind === 'card' ? null : line.kind === 'accepted' ? `${line.text}${line.label}` : line.kind === 'dismissed' ? words.dismissed : line.text;

/** The proposals with `view` in its ordinal's place: the one of that ordinal replaced, or `view` put in order. The others keep their identity. */
export function withProposal(list: readonly ProposalView[], view: ProposalView): ProposalView[] {
  const others = list.filter((p) => p.ordinal !== view.ordinal);
  const at = others.findIndex((p) => p.ordinal > view.ordinal);
  return at === -1 ? [...others, view] : [...others.slice(0, at), view, ...others.slice(at)];
}

/** The thread with one proposal of one answer as main now has it: only that message and its proposals are new. */
export function patchProposal(thread: SessionThread, messageId: string, view: ProposalView): SessionThread {
  return { ...thread, messages: thread.messages.map((m) => (m.id === messageId ? { ...m, proposals: withProposal(m.proposals, view) } : m)) };
}

/**
 * Why the save is off (spec 13.5), or null — four reasons: the answer still comes (then 버리기 and 고치기 are off too), or the material is in the
 * trash, taken out of the session, deleted for good. `material`: the state of the thread's row of the proposal's key (`target.materials`, the
 * home's row too); undefined while the thread lists none.
 */
export function actionsOff(v: ProposalView, o: { streaming: boolean; material: SessionMaterialState | undefined }): string | null {
  if (o.streaming) return words.receiving;
  if (v.state !== 'pending') return null;
  if (o.material === 'trashed') return words.offTrashed;
  if (o.material === 'removed') return words.offRemoved;
  if (o.material === 'purged') return words.offPurged;
  return null;
}

/** What 고치기's fields hold: a note's text, or a check question's question and answer. */
export type ProposalDraft = { text: string } | { question: string; answer: string };

/** The fields as 고치기 opens them: the proposal's own words. */
export function draftOf(v: ProposalView): ProposalDraft {
  return v.kind === 'note' ? { text: v.note?.text ?? '' } : { question: v.check?.question ?? '', answer: v.check?.answer ?? '' };
}

/** The edited words the save sends (spec 13.6 — main trims them and checks their lengths), or null while a field is blank: the save is off then. */
export function editedOf(draft: ProposalDraft): ProposalDraft | null {
  const blank = (s: string) => s.trim() === '';
  if ('text' in draft) return blank(draft.text) ? null : { text: draft.text };
  return blank(draft.question) || blank(draft.answer) ? null : { question: draft.question, answer: draft.answer };
}
