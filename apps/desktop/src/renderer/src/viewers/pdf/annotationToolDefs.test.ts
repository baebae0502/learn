import { describe, expect, it } from 'vitest';
import { colorEntries, foldedHint, foldedEntries, sizeEntries, toolTip, TOOL_BUTTONS } from './annotationToolDefs';

describe('the annotation tools as data', () => {
  it('has the five tool buttons in the group order, each with its command and its key', () => {
    expect(TOOL_BUTTONS.map((b) => [b.tool, b.command])).toEqual([
      ['highlight', 'annotate.highlight'],
      ['underline', 'annotate.underline'],
      ['note', 'annotate.note'],
      ['pen', 'annotate.pen'],
      ['eraser', 'annotate.eraser'],
    ]);
  });

  it('a tool tooltip is its name and key; a pressed one adds the way back', () => {
    expect(toolTip('pen', 'select', 'linux')).toEqual({ label: '펜', keys: 'P' });
    expect(toolTip('pen', 'pen', 'linux')).toEqual({ label: '펜', keys: 'P', hint: '— 다시 누르면 선택 도구로' });
  });

  it('the colour rows are the eight tag colours with the one in force checked', () => {
    const rows = colorEntries(3);
    expect(rows.map((r) => r.label)).toEqual(['노랑', '빨강', '초록', '파랑', '보라', '자홍', '주황', '회색']);
    expect(rows.filter((r) => r.checked).map((r) => r.id)).toEqual(['color:3']);
    expect(rows[0]?.swatch).toBe('var(--tag-1)');
  });

  it('the size rows are three, with a preview line of 1, 2 and 4 px', () => {
    const rows = sizeEntries(2);
    expect(rows.map((r) => [r.label, r.stroke, r.checked])).toEqual([['가늘게', 1, false], ['보통', 2, true], ['굵게', 4, false]]);
  });

  it('the folded menu: six tools with the current one checked, a rule, then the colour and the size as submenus', () => {
    const entries = foldedEntries({ tool: 'pen', color: 1, size: 2 }, 'linux');
    const [tools, sep, color, size] = entries;
    expect(tools).toMatchObject({ items: [{ label: '하이라이트', keys: 'H' }, { label: '밑줄', keys: 'U' }, { label: '노트', keys: 'N' }, { label: '펜', keys: 'P', checked: true }, { label: '지우개', keys: 'E' }, { label: '선택', keys: 'esc' }] });
    expect(sep).toEqual({ separator: true });
    expect(color).toMatchObject({ submenu: true, label: '필기\u00a0색' });
    expect(size).toMatchObject({ submenu: true, label: '굵기' });
    expect(entries).toHaveLength(4);
  });
});

describe('the folded button\'s tooltip line (spec 17, carry-over 12)', () => {
  it('says the five tools with their keys, and can break only after a dot: a tool, its key and its dot are bound, so no line begins with a dot', () => {
    const line = foldedHint('darwin');
    expect(line.replace(/\u00a0/g, ' ')).toBe('— 하이라이트 H · 밑줄 U · 노트 N · 펜 P · 지우개 E');
    // The only plain spaces are the one after the dash and the ones after each dot: the places a line may end.
    expect(line.split(' ').slice(1).map((p) => p.endsWith('\u00a0·') || p === line.split(' ').at(-1))).toEqual([true, true, true, true, true]);
  });
});
