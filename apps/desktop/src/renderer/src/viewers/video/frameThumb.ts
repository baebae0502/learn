/** A stroke of the 112 x 63 thumbnail in px (spec 10.5): twice its share of the box's height, and never under one px, so the thinnest still shows on a 1x screen. */
export const thumbStrokeWidth = (share: number, boxHeight: number): number => Math.max(1, share * boxHeight * 2);

/** The picture as bytes: the base64 string is let go once this is made, so a pane of cards holds the pictures once. */
export function imageBlob(base64: string, mime: string): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** The query key of a card's picture (spec 10.5). */
export const imageKey = (id: string) => ['annotations', 'image', id] as const;
