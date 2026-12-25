import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { ImageOff } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { frameBox, type FrameStroke } from '@learn/domain';
import { api, unwrap } from '../../api';
import { t } from '../../strings';
import { Icon } from '../../ui/Icon';
import { imageBlob, imageKey, thumbStrokeWidth } from './thumbMath';
import { overlayDraw } from './frameStage';

/** The thumbnail's own size (spec 10.5): a 16:9 box, the picture inside it as `object-fit: contain` leaves it. */
export const THUMB = { width: 112, height: 63 } as const;

const NONE: ReadonlySet<number> = new Set();

/** True once the box has been near the viewport: a pane of many cards asks the library only for the pictures it shows. */
function useNearView(): [(el: HTMLElement | null) => void, boolean] {
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');
  const observer = useRef<IntersectionObserver | null>(null);
  // Read by the ref callback, which is made once: a callback that changed with `near` would be called again by React on every render, disconnecting and making the observer anew.
  const seen = useRef(near);
  const ref = useCallback((el: HTMLElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el || seen.current) return;
    observer.current = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        seen.current = true;
        setNear(true);
        observer.current?.disconnect();
      }
    }, { rootMargin: '200px' });
    observer.current.observe(el);
  }, []);
  useEffect(() => () => observer.current?.disconnect(), []);
  return [ref, near];
}

/**
 * The card's picture as bytes. A card made now has it already (seeded when it was made); another is read from the library when its row nears the view, and the
 * base64 of the reply is let go of at once: the cache keeps the decoded bytes only.
 */
function usePicture(id: string, enabled: boolean): { blob: Blob | null; failed: boolean } {
  const q = useQuery({
    queryKey: imageKey(id),
    queryFn: async () => {
      const r = await unwrap(api().annotations.image({ annotationId: id }));
      return imageBlob(r.data, r.mime);
    },
    enabled,
    // The picture of a card made in another window may be asked for just before its commit lands.
    retry: 3,
    retryDelay: 400,
    gcTime: 60_000,
  });
  return { blob: q.data ?? null, failed: q.isError };
}

/**
 * A card row's thumbnail (spec 10.5): the picture on the stage's dark, and over the picture's own box an SVG of the card's strokes in the same 0–1 coordinates
 * the stage's overlay is drawn from, so a stroke stands on the same part of the picture. The strokes are drawn only once the picture is, never on the bare dark.
 */
export function FrameThumb({ id, clock, size, strokes }: { id: string; clock: string; size: { width: number; height: number }; strokes: readonly FrameStroke[] }) {
  const [ref, near] = useNearView();
  const { blob, failed } = usePicture(id, near);
  const [url, setUrl] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState(false);
  // The address is made and let go of in one effect, so a remount (StrictMode) makes its own.
  useEffect(() => {
    if (!blob) return;
    const made = URL.createObjectURL(blob);
    setUrl(made);
    setLoaded(false);
    return () => {
      URL.revokeObjectURL(made);
      setUrl(null);
    };
  }, [blob]);
  const label = t.annotations.frame.thumb(clock);
  if (failed || broken) {
    return (
      <div ref={ref} className="frame-thumb is-fail" role="img" aria-label={`${label} · ${t.annotations.frame.thumbFailed}`} data-testid="frame-thumb">
        <Icon icon={ImageOff} size="md" />
      </div>
    );
  }
  const box = frameBox(THUMB, size);
  const paths = box && loaded ? overlayDraw(strokes, null, NONE, { left: 0, top: 0, width: 1, height: 1 }) : [];
  const style = box ? ({ left: box.left, top: box.top, width: box.width, height: box.height } as CSSProperties) : undefined;
  return (
    <div ref={ref} className="frame-thumb" role="img" aria-label={label} data-testid="frame-thumb" data-loaded={loaded ? '' : undefined}>
      {url && <img src={url} alt="" draggable={false} onLoad={() => setLoaded(true)} onError={() => setBroken(true)} />}
      {box && loaded && (
        <svg className="frame-strokes" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" style={style} data-testid="frame-thumb-strokes">
          {paths.map((p) => (
            <path key={p.index} d={p.d} style={{ stroke: `var(--annot-${p.color}-ink-dark)`, strokeWidth: thumbStrokeWidth(p.width, box.height) } as CSSProperties} />
          ))}
        </svg>
      )}
    </div>
  );
}
