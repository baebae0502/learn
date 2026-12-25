/**
 * The two lucide icons the page marks of annotations draw (spec 4.2): `sticky-note` on a note's mark and `message-square` on the tail of a
 * highlight or an underline that carries a note. Their path data, as lucide-react 1.60 holds it, ISC License — Copyright (c) 2026 Lucide
 * Icons and Contributors: permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby
 * granted, provided that the above copyright notice and this permission notice appear in all copies. The package gives its icon data no
 * typings or export path, so the two nodes are kept here and drawn with `createElementNS` (never `innerHTML`).
 */
export type IconNode = ReadonlyArray<{ readonly d: string }>;

export const STICKY_NOTE: IconNode = [
  { d: 'M21 9a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2z' },
  { d: 'M15 3v5a1 1 0 0 0 1 1h5' },
];

export const MESSAGE_SQUARE: IconNode = [
  { d: 'M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z' },
];

const SVG = 'http://www.w3.org/2000/svg';

/** An `svg` of `size` CSS px holding the icon's paths in its 24-unit grid; the stroke is `currentColor`. */
export function iconElement(node: IconNode, size: number): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const part of node) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', part.d);
    svg.append(path);
  }
  return svg;
}
