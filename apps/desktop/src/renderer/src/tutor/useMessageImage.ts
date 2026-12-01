import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '../api';
import { keys } from '../data/queries';
import { sentFrameUrl, useTutorTab } from './tutorStore';

const bytesOf = (base64: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/**
 * The picture a question carried, for its bubble: while the tab's turn for it is sent, the address its chip had (nothing is read); else
 * the stored one (sessions:image), as a blob: address that is let go when the bubble leaves the screen. Null while it is read, and when
 * there is none. `ordinal`: the passage's 0-based number in the question (none: the first, and a sent picture is the question's one). `enabled`: only a question that sent a picture has one to read.
 */
export function useMessageImage(messageId: string, enabled: boolean, ordinal?: number): string | null {
  const sent = useTutorTab((s) => sentFrameUrl(s, messageId, ordinal));
  const read = useQuery({
    queryKey: keys.sessionImage(messageId, ordinal ?? 0),
    // The bytes are kept as a blob, not as the base64 the IPC carries: a thread of pictures would hold every string.
    queryFn: async () => {
      const image = await unwrap(api().sessions.image({ messageId, ordinal: ordinal ?? 0 }));
      return new Blob([bytesOf(image.data)], { type: image.mime });
    },
    enabled: enabled && sent === null,
    gcTime: 0,
  });
  const [url, setUrl] = useState<string | null>(null);
  // The sent address stays on the element until the stored picture replaces it: the element keeps the picture it decoded, so the
  // bubble does not go blank while the read is out.
  const [held, setHeld] = useState<string | null>(null);
  useEffect(() => {
    if (sent !== null) setHeld(sent);
  }, [sent]);
  const blob = read.data;
  useEffect(() => {
    if (blob === undefined) return;
    const made = URL.createObjectURL(blob);
    setUrl(made);
    return () => {
      URL.revokeObjectURL(made);
      setUrl(null);
    };
  }, [blob]);
  return sent ?? url ?? held;
}
