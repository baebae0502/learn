import { useEffect, useMemo, useState } from 'react';
import type { Cue } from '@learn/domain';
import { useReaderScope } from '../readerScope';
import { activeCues, cueLines, indexCues, type CueIndex } from './activeCues';

/** The cues on, with the index they were found in: a new track's index never reads another track's list. */
interface Active {
  index: CueIndex | null;
  list: readonly number[];
}
const NONE: readonly number[] = [];
const sameList = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * The lines the cues on show at the playhead, one per cue in start order (spec 6.4). The playhead is the store's time, which the reader feeds
 * from every shown frame while it plays and from `seeked` when it is paused or moved, so a cue changes within a frame; the state changes
 * only when the set of cues does. The text is written to the store once for the tests (cueText), the run the cues on span beside it
 * (activeCueRange) whether or not captions are shown.
 */
export function useCueLines(cues: readonly Cue[] | undefined, on: boolean): string[] {
  const store = useReaderScope().video;
  const index = useMemo(() => (cues ? indexCues(cues) : null), [cues]);
  const [found, setFound] = useState<Active>({ index: null, list: NONE });

  useEffect(() => {
    if (!index) {
      setFound({ index, list: NONE });
      return;
    }
    const sync = () => {
      const next = activeCues(index, store.getState().timeMs);
      setFound((prev) => (prev.index === index && sameList(prev.list, next) ? prev : { index, list: next }));
    };
    sync();
    return store.subscribe(sync);
  }, [index, store]);

  // What was found in an older index (one render behind a track switch) is not read through the new one.
  const active = found.index === index ? found.list : NONE;
  // The cues on are found whether or not captions are shown (the sentence now follows the playhead, spec 3.4 ③); only the drawn lines follow `on`.
  const lines = useMemo(() => (index && on ? cueLines(index, active) : []), [index, active, on]);
  const text = lines.length > 0 ? lines.join('\n') : null;
  useEffect(() => {
    store.getState().patch({ cueText: text });
  }, [text, store]);
  // The run the cues on span, for 지금 문장 붙이기: an index of the same track as the lines (`active` is read through `found.index`).
  const from = active[0];
  const to = active.at(-1);
  useEffect(() => {
    const now = store.getState().activeCueRange;
    if (from === undefined || to === undefined) {
      if (now !== null) store.getState().patch({ activeCueRange: null });
    } else if (now?.from !== from || now.to !== to) {
      store.getState().patch({ activeCueRange: { from, to } });
    }
  }, [from, to, store]);
  return lines;
}
