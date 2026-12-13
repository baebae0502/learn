import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { app } from 'electron';
import {
  Channels, LearnError, emptyInput, formatClock, nowIso, sessionIdInput, sessionsAddMaterialInput, sessionsExportInput, sessionsImageInput, sessionsListInput, sessionsRemoveMaterialInput, sessionsRenameInput,
  sessionsSearchInput, toLearnError,
  type SessionsChanged,
} from '@learn/domain';
import type { ConversationsRepository } from '@learn/db';
import { safeBaseName, sessionMarkdown, writeFileAtomic } from '@learn/library';
import { tutor as tutorCopy } from '../../renderer/src/strings/tutor';
import { broadcast } from '../events';
import { timeLast } from '../perf';
import { mainStrings } from '../strings';
import type { TutorService } from '../tutor/service';
import { exportError, lastExportFolder } from './library';
import type { Handle, IpcDeps } from './register';
import { saveExport, shownTime } from './save-export';

/** The tutor's sessions (spec 12): reads, and the changes the session list makes — each announced to every window once it is written. */
export function registerSessionsIpc(handle: Handle, deps: IpcDeps): void {
  const repo = (): ConversationsRepository => deps.getContext().conversations;
  // The service exists once the library is open; the context is read first so a closed library answers as the other channels do.
  const tutor = (): TutorService => {
    repo();
    if (!deps.tutor) throw new LearnError('LIBRARY_UNAVAILABLE', mainStrings.library.unavailable);
    return deps.tutor;
  };
  /** A change the repository made (it refuses one that changes nothing): its item goes with the notice. */
  const announce = (r: ConversationsRepository, reason: SessionsChanged['reason'], conversationId: string): void => {
    const c = r.conversation(conversationId);
    if (c) broadcast('sessions:changed', { reason, itemIds: [c.itemId], conversationIds: [conversationId] });
  };

  handle(Channels.sessions.list, sessionsListInput, ({ itemId }) => repo().list(itemId));
  handle(Channels.sessions.recent, emptyInput, () => repo().recent());
  // The tutor's thread carries what main judged of each answer's cites; without the tutor (no library service) the stored thread is all there is.
  handle(Channels.sessions.get, sessionIdInput, ({ conversationId }) => (deps.tutor ? deps.tutor.thread(conversationId) : repo().thread(conversationId)));

  // The handler records nothing of the picture: not its bytes, not its base64.
  handle(Channels.sessions.image, sessionsImageInput, ({ messageId, ordinal }) => {
    const image = repo().visibleMessageImage(messageId, ordinal);
    if (!image) throw new LearnError('NOT_FOUND', mainStrings.imageMissing);
    return { mime: image.mime, data: Buffer.from(image.bytes).toString('base64'), width: image.width, height: image.height };
  });

  // The service refuses a session whose answer is coming and announces the change itself (sessions:changed, reason materials).
  handle(Channels.sessions.addMaterial, sessionsAddMaterialInput, (input) => tutor().addMaterial(input));
  handle(Channels.sessions.removeMaterial, sessionsRemoveMaterialInput, (input) => tutor().removeMaterial(input));
  handle(Channels.sessions.search, sessionsSearchInput, ({ query }) => timeLast('sessionsSearch', () => repo().search(query)));

  handle(Channels.sessions.rename, sessionsRenameInput, ({ conversationId, title }) => {
    const r = repo();
    const renamed = r.rename(conversationId, title);
    announce(r, 'renamed', conversationId);
    return renamed;
  });

  // A session whose answer is coming is stopped first (as 중지 stops it): no answer, and no 중지 for it, outlives the delete. Its
  // answer ends stopped, which 실행 취소 brings back with the session.
  handle(Channels.sessions.delete, sessionIdInput, ({ conversationId }) => {
    const r = repo();
    deps.tutor?.stopConversation(conversationId);
    r.remove(conversationId, nowIso());
    announce(r, 'deleted', conversationId);
  });

  handle(Channels.sessions.restore, sessionIdInput, ({ conversationId }) => {
    const r = repo();
    r.restore(conversationId);
    announce(r, 'restored', conversationId);
  });

  // 세션 내보내기… (M9b spec 13.11): the session as Markdown through the one save panel. A session that is gone (deleted, or its item in the
  // trash) answers NOT_FOUND before any panel and after it, read again then; the clocks are each material's own length, read with it. The log
  // has counts and a time, never a word of the session.
  handle(Channels.sessions.export, sessionsExportInput, async ({ conversationId }, event) => {
    const first = tutor().thread(conversationId);
    const words = mainStrings.sessionExport;
    return saveExport(event, deps, {
      options: {
        title: words.title,
        defaultPath: path.join(lastExportFolder() ?? app.getPath('downloads'), `${safeBaseName(first.session.title)}.md`),
        properties: ['createDirectory', 'showOverwriteConfirmation'],
        filters: [{ name: words.filterName, extensions: ['md'] }],
      },
      reread: () => ({ thread: tutor().thread(conversationId), lengths: tutor().materialLengths(conversationId) }),
      write: async (file, { thread, lengths }) => {
        const started = performance.now();
        const text = sessionMarkdown(thread, {
          // A reground turn, and a saved note or check question deleted since, are written in the transcript's own words (its bubble's sentence, else
          // 원문 근거 요청; the card's line): the renderer's strings, read here, not copied.
          words: { ...words.file, reground: tutorCopy.scope.reground, removedNote: tutorCopy.proposal.removedNote, removedCheck: tutorCopy.proposal.removedCheck },
          regroundWords: tutorCopy.unverified,
          shown: (iso) => shownTime(new Date(iso)),
          agentName: (id) => words.agentNames[id],
          clock: (ms, key) => formatClock(ms, lengths.get(key) ?? ms),
          page: (page1, para1) => (para1 === null ? mainStrings.tutor.pageLabel(page1) : mainStrings.tutor.paragraphLabel(page1, para1)),
        });
        await writeFileAtomic(file, text);
        const turns = thread.messages.filter((m) => m.role === 'user').length;
        const proposals = thread.messages.reduce((n, m) => n + m.proposals.length, 0);
        console.log(`[sessions] export ok turns=${turns} proposals=${proposals} ms=${Math.round(performance.now() - started)}`);
      },
      failure: (e) => {
        const failure = exportError(e);
        console.log(`[sessions] export failed code=${toLearnError(failure).code}`);
        return failure;
      },
      remember: true,
    });
  });
}
