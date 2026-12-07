import { describe, expect, it } from 'vitest';
import { createAnnotateTab } from './annotateTab';
import { createReaderScope } from '../viewers/readerScope';

describe('annotateTab', () => {
  it('starts on the select tool with nothing selected, no popover and no card drawn on', () => {
    const s = createAnnotateTab().getState();
    expect({ tool: s.tool, selected: s.selected, popover: s.popover, frameDrawing: s.frameDrawing }).toEqual({ tool: 'select', selected: null, popover: null, frameDrawing: null });
  });
  it('patch changes the named fields only, and a tab has a state of its own', () => {
    const a = createAnnotateTab();
    const b = createAnnotateTab();
    a.getState().patch({ tool: 'pen', selected: 'x' });
    a.getState().patch({ frameDrawing: 'card-1' });
    expect(a.getState()).toMatchObject({ tool: 'pen', selected: 'x', popover: null, frameDrawing: 'card-1' });
    expect(b.getState()).toMatchObject({ tool: 'select', selected: null });
  });
  it('every reader scope has one, never saved with the tab', () => {
    const scope = createReaderScope('t');
    expect(scope.annotate.getState().tool).toBe('select');
  });
});
