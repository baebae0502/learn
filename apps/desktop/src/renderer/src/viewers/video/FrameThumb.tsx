import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { ImageOff } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { frameBox, type FrameStroke } from '@learn/domain';
import { api, unwrap } from '../../api';
import { t } from '../../strings';
import { Icon } from '../../ui/Icon';
import { overlayDraw } from './frameStage';

/** The thumbnail's own size (spec 10.5): a 16:9 box, the picture inside it as `object-fit: contain` leaves it. */
export const THUMB = { width: 112, height: 63 } as const;

const NONE: ReadonlySet<number> = new Set();

/** The card's picture as a `blob:` address (spec 10.5): read from the library once, let go of when the row goes. */
function usePicture(id: string): { url: string | null; failed: boolean } {
  const q = useQuery({
    queryKey: ['annotations', 'image', id],
    queryFn: () => unwrap(api().annotations.image({ annotationId: id })),
    // The card is written when it is made and its picture is stored with it, but the row can ask before that commit lands: it asks again a few times.
    retry: 8,
    retryDelay: 300,
    // A picture is up to a MiB of base64: it is not kept for long once no row shows it.
    gcTime: 60_000,
  });
  const data = q.data;
  const url = useMemo(() => {
    if (!data) return null;
    const bin = atob(data.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: data.mime }));
  }, [data]);
  useEffect(() => () => (url ? URL.revokeObjectURL(url) : undefined), [url]);
  return { url, failed: q.isError };
}

/**
 * A card row's thumbnail (spec 10.5): the picture on the stage's dark, and over the picture's own box an SVG of the card's strokes in the same 0–1 coordinates
 * the stage's overlay is drawn from, so a stroke stands on the same part of the picture. The box is the card's frame ratio, so a letterboxed picture's strokes
 * are not stretched to the thumbnail.
 */
export function FrameThumb({ id, clock, size, strokes }: { id: string; clock: string; size: { width: number; height: number }; strokes: readonly FrameStroke[] }) {
  const { url, failed } = usePicture(id);
  const [broken, setBroken] = useState(false);
  const label = t.annotations.frame.thumb(clock);
  if (failed || broken) {
    return (
      <div className="frame-thumb is-fail" role="img" aria-label={`${label} · ${t.annotations.frame.thumbFailed}`} data-testid="frame-thumb">
        <Icon icon={ImageOff} size="md" />
      </div>
    );
  }
  const box = frameBox(THUMB, size);
  const paths = box ? overlayDraw(strokes, null, NONE, { left: 0, top: 0, width: 1, height: 1 }) : [];
  const style = box ? ({ left: box.left, top: box.top, width: box.width, height: box.height } as CSSProperties) : undefined;
  return (
    <div className="frame-thumb" role="img" aria-label={label} data-testid="frame-thumb" data-loaded={url ? '' : undefined}>
      {url && <img src={url} alt="" draggable={false} onError={() => setBroken(true)} />}
      {box && (
        <svg className="frame-strokes" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" style={style} data-testid="frame-thumb-strokes">
          {paths.map((p) => (
            <path key={p.index} d={p.d} style={{ stroke: `var(--annot-${p.color}-ink-dark)`, strokeWidth: p.width * box.height } as CSSProperties} />
          ))}
        </svg>
      )}
    </div>
  );
}
