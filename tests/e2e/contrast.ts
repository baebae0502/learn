// The contrast of what is drawn in a box of the page, measured on the picture (M9a): the peak ink against the box's own most common colour.
import type { Locator, Page } from '@playwright/test';
import { decodePng, luma, type RgbaImage } from '../evidence/png';
import { modeColour } from '../evidence/image-stats';

/**
 * The macOS vibrancy material behind a transparent window, as the macos-15 runner measured it (tokens.test.ts MATERIALS): light #f6f6f6
 * active and #ececec inactive; dark #404040, #383838 and #141414. The page cannot read it, so a measure over it takes each and the lowest ratio.
 */
export const VIBRANCY_MATERIALS = { light: ['#f6f6f6', '#ececec'], dark: ['#404040', '#383838', '#141414'] } as const;

const hexRgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const lin = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const relLum = (c: readonly number[]) => 0.2126 * lin(c[0]!) + 0.7152 * lin(c[1]!) + 0.0722 * lin(c[2]!);

/**
 * WCAG contrast of the peak ink of a picture against its most common colour, every pixel composited over `backdrop` first. A page screenshot
 * keeps the alpha of what the page leaves transparent: over the Mac's vibrancy the sidebar is alpha 0 and a selected row's fill alpha 33, so
 * read as it stands the fill's own (23,31,31) was "the background" (Mac all 48703731432: the light card hint read 2.37).
 */
export function peakInkContrast(png: RgbaImage, backdrop: readonly [number, number, number]): number {
  const flat: RgbaImage = { width: png.width, height: png.height, data: new Uint8Array(png.data.length) };
  for (let i = 0; i < png.data.length; i += 4) {
    const a = png.data[i + 3]! / 255;
    for (let c = 0; c < 3; c++) flat.data[i + c] = Math.round(png.data[i + c]! * a + backdrop[c]! * (1 - a));
    flat.data[i + 3] = 255;
  }
  const bg = modeColour(flat, { x0: 0, y0: 0, x1: flat.width, y1: flat.height });
  let ink: [number, number, number] = bg;
  let best = 0;
  for (let i = 0; i < flat.data.length; i += 4) {
    const c: [number, number, number] = [flat.data[i]!, flat.data[i + 1]!, flat.data[i + 2]!];
    const d = Math.abs(luma(c) - luma(bg));
    if (d > best) { best = d; ink = c; }
  }
  const [a, b] = [relLum(ink), relLum(bg)].sort((x, y) => y - x);
  return (a! + 0.05) / (b! + 0.05);
}

/**
 * WCAG contrast of the peak ink of an element against its own most common colour (the critic's measure). What the page leaves transparent is
 * composited over white, or, under the Mac's vibrancy (`data-vibrancy="1"`), over each measured material of the theme, and the lowest ratio
 * is the result.
 */
export async function inkContrast(page: Page, loc: Locator, inset = 0): Promise<number> {
  const at = (await loc.boundingBox())!;
  const png = decodePng(inset === 0 ? await loc.screenshot() : await page.screenshot({ clip: { x: at.x + inset, y: at.y + inset, width: Math.max(2, at.width - 2 * inset), height: Math.max(2, at.height - 2 * inset) } }));
  const look = await page.evaluate(() => ({ vibrancy: document.documentElement.dataset['vibrancy'] === '1', dark: matchMedia('(prefers-color-scheme: dark)').matches }));
  const backdrops: readonly string[] = look.vibrancy ? VIBRANCY_MATERIALS[look.dark ? 'dark' : 'light'] : ['#ffffff'];
  return Math.min(...backdrops.map((b) => peakInkContrast(png, hexRgb(b))));
}

/**
 * WCAG contrast of an element's text against what lies behind it, from the colours the page gives (WCAG 1.4.3 is a ratio of colours): the
 * backgrounds from the element up to the first opaque one, composited, and the text colour on them. For small text whose drawn ink is the
 * rasterizer's: the same 13 px hint peaks at 4.71 in grayscale and at 4.44 in LCD subpixel antialiasing (fontconfig rgba=rgb, as Linux CI
 * draws it, 48694231272), over colours of 4.84.
 *
 * Over the macOS vibrancy material (`data-vibrancy="1"`: the window and the sidebar are transparent) no layer is opaque and what lies behind is
 * the system's, which the page cannot read and a page screenshot draws as near black (Mac all 48703731432: the light hint "measured" 2.37 there,
 * 5.1 in the window shot). The materials measured on the macos-15 runner stand in (tokens.test.ts: light #f6f6f6 active and #ececec inactive;
 * dark #404040, #383838 and #141414), and the lowest ratio over them is the result. `vibrancy: true` measures that look on a window without it
 * (the attribute is set and removed within one task, so no frame is drawn with it).
 */
export async function cssContrast(loc: Locator, opts: { vibrancy?: boolean } = {}): Promise<number> {
  return loc.evaluate((el, [emulate, materials]) => {
    const root = document.documentElement;
    const had = root.getAttribute('data-vibrancy');
    if (emulate) root.setAttribute('data-vibrancy', '1');
    try {
      const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      const rgba = (css: string): [number, number, number, number] => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        const d = ctx.getImageData(0, 0, 1, 1).data;
        return [d[0]!, d[1]!, d[2]!, d[3]! / 255];
      };
      const over = (top: number[], bottom: number[]) => [0, 1, 2].map((i) => top[i]! * top[3]! + bottom[i]! * (1 - top[3]!)).concat(1);
      const layers: number[][] = [];
      let opaque = false;
      for (let n: Element | null = el; n !== null; n = n.parentElement) {
        const c = rgba(getComputedStyle(n).backgroundColor);
        if (c[3] > 0) layers.push(c);
        if (c[3] === 1) {
          opaque = true;
          break;
        }
      }
      const dark = matchMedia('(prefers-color-scheme: dark)').matches;
      const backdrops: readonly string[] = !opaque && root.getAttribute('data-vibrancy') === '1' ? materials[dark ? 'dark' : 'light'] : ['#ffffff'];
      const lin = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
      const L = (c: number[]) => 0.2126 * lin(c[0]!) + 0.7152 * lin(c[1]!) + 0.0722 * lin(c[2]!);
      const ratios = backdrops.map((b) => {
        let bg = rgba(b) as number[];
        for (const c of [...layers].reverse()) bg = over(c, bg);
        const fg = over(rgba(getComputedStyle(el).color), bg);
        const [a, z] = [L(fg), L(bg)].sort((x, y) => y - x);
        return (a! + 0.05) / (z! + 0.05);
      });
      return Math.min(...ratios);
    } finally {
      if (emulate) {
        if (had === null) root.removeAttribute('data-vibrancy');
        else root.setAttribute('data-vibrancy', had);
      }
    }
  }, [opts.vibrancy === true, VIBRANCY_MATERIALS] as const);
}
