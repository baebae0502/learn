import type { ItemType } from '@learn/domain';
import { useItem } from '../data/queries';
import { useReader } from '../viewers/pdf/readerStore';
import { useReaderScope } from '../viewers/readerScope';
import { useVideo } from '../viewers/video/videoStore';

/** What the tab's item is: the tutor's words, its icon and its checks follow it (a PDF while the item is not read yet). */
export function useItemKind(): ItemType {
  return useItem(useReaderScope().id).data?.type ?? 'pdf';
}

/** The length of the video or audio the tab shows, in ms (0 while it is not known); a PDF has none. */
export function useDurationMs(): number {
  return useVideo((s) => s.durationMs);
}

/** Whether the tab's material is still opening: no PDF with its pages and no video or audio that plays (a question needs one). */
export function useReaderOpening(): boolean {
  const pdf = useReader((s) => s.pdf?.ready === true);
  const time = useVideo((s) => s.status === 'ready' && s.durationMs >= 1);
  return !pdf && !time;
}
