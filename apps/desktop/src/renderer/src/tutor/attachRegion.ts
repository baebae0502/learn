import type { PDFDocumentProxy } from 'pdfjs-dist';
import { TUTOR_LIMITS } from '@learn/domain';
import type { ReaderScope } from '../viewers/readerScope';
import { captureRegion, type RegionRect } from '../viewers/pdf/captureRegion';
import { basketKeyOf, basketStore } from './basketStore';
import { questionOnTheWay } from './useSend';
import { answerComingIn } from './useSessionThread';
import { materialInSession } from './watchSelections';

/**
 * A region chosen on the page (spec 4.1–4.3): drawn again as a picture with the words inside it, and added to the basket of the session the tab
 * shows, after the others; the composer takes the focus. While this tab's question waits, is on its way or has an answer coming, or its material
 * has left the session, nothing is done (as 지금 화면 붙이기), and a picture that comes back after one of those began is let go. A picture the basket will
 * not take (four pictures, eight passages, the words' limit) is refused with its reason; one that could not be drawn says so in one line (3 s).
 */
export async function attachRegion(scope: ReaderScope, o: { doc: PDFDocumentProxy; revisionId: string; rect: RegionRect; rotation: 0 | 90 | 180 | 270; annotationMode: number; capture?: typeof captureRegion }): Promise<void> {
  const held = (): boolean => questionOnTheWay(scope.id) || scope.tutor.getState().waiting !== null || answerComingIn(scope) !== null;
  if (held() || !materialInSession(scope)) return;
  let region: Awaited<ReturnType<typeof captureRegion>>;
  try {
    region = await (o.capture ?? captureRegion)(o);
  } catch (e) {
    console.warn(`[tutor] region not attached: ${(e as Error | undefined)?.name ?? 'Error'}`);
    scope.tutor.getState().failRegion();
    return;
  }
  if (held() || !materialInSession(scope)) {
    URL.revokeObjectURL(region.url);
    return;
  }
  const tab = scope.tutor.getState();
  // The basket lets go of a picture it refuses, so a refusal has no address left to revoke here.
  const result = basketStore.getState().add(basketKeyOf(tab.conversationId, scope.id), { id: crypto.randomUUID(), itemId: scope.id, question: null, kind: 'region', region });
  if (result === 'full' || result === 'images' || result === 'chars') tab.refuse(result);
  tab.focusComposer();
}

/** What the basket holds of one kind of picture or another: the pictures of a question are at most four (spec 3.1). */
const picturesOf = (scope: ReaderScope): number => (basketStore.getState().baskets[basketKeyOf(scope.tutor.getState().conversationId, scope.id)] ?? []).filter((p) => p.kind === 'frame' || p.kind === 'region').length;

/**
 * ⌥⌘A and the composer's button (spec 4.1): the mode is turned off when it is on; else the tutor is shown and the mode turned on — unless this
 * tab's question is held, its material has left the session, or the basket already holds four pictures (the one line says so), where nothing is done.
 */
export function toggleRegionMode(scope: ReaderScope, showTutor: () => void): void {
  const reader = scope.reader.getState();
  if (reader.regionMode) {
    reader.setRegionMode(false);
    return;
  }
  const held = questionOnTheWay(scope.id) || scope.tutor.getState().waiting !== null || answerComingIn(scope) !== null;
  if (held || !materialInSession(scope)) return;
  showTutor();
  if (picturesOf(scope) >= TUTOR_LIMITS.imagesPerQuestion) {
    scope.tutor.getState().refuse('images');
    return;
  }
  reader.setRegionMode(true);
}
