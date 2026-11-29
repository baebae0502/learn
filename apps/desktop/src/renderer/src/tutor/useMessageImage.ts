import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '../api';
import { keys } from '../data/queries';
import { sentFrameOf } from './tutorStore';

const bytesOf = (base64: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/**
 * The picture a question carried, for its bubble: the address its chip had when this window sent it (nothing is read), else the stored
 * one (sessions:image), as a blob: address that is let go when the bubble leaves the screen. Null while it is read, and when there
 * is none. `enabled`: only a question that sent a picture has one to read.
 */
export function useMessageImage(messageId: string, enabled: boolean): string | null {
  const sent = sentFrameOf(messageId);
  const read = useQuery({
    queryKey: keys.sessionImage(messageId),
    queryFn: () => unwrap(api().sessions.image({ messageId })),
    enabled: enabled && sent === null,
    // The base64 is not kept past the bubble: a thread of pictures would hold them all.
    gcTime: 0,
  });
  const [url, setUrl] = useState<string | null>(null);
  const image = read.data;
  useEffect(() => {
    if (image === undefined) return;
    const made = URL.createObjectURL(new Blob([bytesOf(image.data)], { type: image.mime }));
    setUrl(made);
    return () => {
      URL.revokeObjectURL(made);
      setUrl(null);
    };
  }, [image]);
  return sent?.url ?? url;
}
