import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MESSAGE_SQUARE, STICKY_NOTE, iconElement } from './iconPaths';

/** The unit tests run in node: a stand-in document that records what `iconElement` makes through createElementNS (no markup is parsed). */
interface Made { ns: string; tag: string; attrs: Record<string, string>; children: Made[] }
beforeEach(() => {
  vi.stubGlobal('document', {
    createElementNS: (ns: string, tag: string): Made & { setAttribute(k: string, v: string): void; append(c: Made): void } => {
      const el = { ns, tag, attrs: {} as Record<string, string>, children: [] as Made[], setAttribute: (k: string, v: string) => void (el.attrs[k] = v), append: (c: Made) => void el.children.push(c) };
      return el;
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('the two icons of the page marks', () => {
  it('draws sticky-note as an svg of two paths and message-square as one, in the 24-unit grid at the size asked', () => {
    const note = iconElement(STICKY_NOTE, 14) as unknown as Made;
    expect(note.ns).toBe('http://www.w3.org/2000/svg');
    expect(note.attrs).toMatchObject({ viewBox: '0 0 24 24', width: '14', height: '14', stroke: 'currentColor' });
    expect(note.children.map((c) => c.tag)).toEqual(['path', 'path']);
    const tail = iconElement(MESSAGE_SQUARE, 10) as unknown as Made;
    expect(tail.attrs['width']).toBe('10');
    expect(tail.children).toHaveLength(1);
    expect(tail.children[0]!.attrs['d']).toMatch(/^M22 17a2 2 0 0 1-2 2H6\.828/);
  });
});
