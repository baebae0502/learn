// The contrast of what is drawn in a box of the page, measured on the picture (M9a): the peak ink against the box's own most common colour.
import type { Locator, Page } from '@playwright/test';
import { decodePng, luma } from '../evidence/png';
import { modeColour } from '../evidence/image-stats';

/** WCAG contrast of the peak ink of an element against its own most common colour (the critic's measure). */
export async function inkContrast(page: Page, loc: Locator, inset = 0): Promise<number> {
  const at = (await loc.boundingBox())!;
  const png = decodePng(inset === 0 ? await loc.screenshot() : await page.screenshot({ clip: { x: at.x + inset, y: at.y + inset, width: Math.max(2, at.width - 2 * inset), height: Math.max(2, at.height - 2 * inset) } }));
  const bg = modeColour(png, { x0: 0, y0: 0, x1: png.width, y1: png.height });
  let ink: [number, number, number] = bg;
  let best = 0;
  for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) {
    const i = (y * png.width + x) * 4;
    const c: [number, number, number] = [png.data[i]!, png.data[i + 1]!, png.data[i + 2]!];
    const d = Math.abs(luma(c) - luma(bg));
    if (d > best) { best = d; ink = c; }
  }
  const lin = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const L = (c: readonly number[]) => 0.2126 * lin(c[0]!) + 0.7152 * lin(c[1]!) + 0.0722 * lin(c[2]!);
  const [a, b] = [L(ink), L(bg)].sort((x, y) => y - x);
  return (a! + 0.05) / (b! + 0.05);
}
