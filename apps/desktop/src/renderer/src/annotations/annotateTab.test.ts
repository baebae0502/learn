import { describe, expect, it } from 'vitest';
import { closePopover, createAnnotateTab, endFrameDrawing, escapeStep, openPopover, pressTool } from './annotateTab';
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
  it('endFrameDrawing puts the pen down, lets the card go and selects the card it ended', () => {
    const a = createAnnotateTab();
    a.getState().patch({ tool: 'eraser', selected: null, frameDrawing: 'card-1' });
    endFrameDrawing(a);
    expect(a.getState()).toMatchObject({ tool: 'select', selected: 'card-1', frameDrawing: null });
  });
  it('a card that is gone is not selected, and a tab with no drawing selects nothing', () => {
    const a = createAnnotateTab();
    a.getState().patch({ tool: 'pen', frameDrawing: 'card-1', selected: 'other' });
    endFrameDrawing(a, () => false);
    expect(a.getState()).toMatchObject({ tool: 'select', selected: 'other', frameDrawing: null });
    endFrameDrawing(a);
    expect(a.getState().selected).toBe('other');
  });
  it('every reader scope has one, never saved with the tab', () => {
    const scope = createReaderScope('t');
    expect(scope.annotate.getState().tool).toBe('select');
  });
});

describe('pressTool: a tool key or button', () => {
  it('picks the tool, and the same tool again goes back to select', () => {
    const tab = createAnnotateTab();
    pressTool(tab, 'pen');
    expect(tab.getState().tool).toBe('pen');
    pressTool(tab, 'pen');
    expect(tab.getState().tool).toBe('select');
    pressTool(tab, 'highlight');
    pressTool(tab, 'eraser'); // another tool replaces it
    expect(tab.getState().tool).toBe('eraser');
    pressTool(tab, 'eraser');
    expect(tab.getState().tool).toBe('select');
  });
  it('pressing select puts the select tool, never toggles away from it', () => {
    const tab = createAnnotateTab();
    pressTool(tab, 'select');
    expect(tab.getState().tool).toBe('select');
  });
  it('leaves the selection and the popover as they are (the tool is its own state)', () => {
    const tab = createAnnotateTab();
    tab.getState().patch({ selected: 'a', popover: 'a' });
    pressTool(tab, 'note');
    expect(tab.getState()).toMatchObject({ tool: 'note', selected: 'a', popover: 'a' });
  });
});

describe('escapeStep: esc does the first of four that applies, one at a time', () => {
  it('closes the popover, then lets go of the selected mark, then leaves the tool, then ends the drawing on a card', () => {
    const tab = createAnnotateTab();
    tab.getState().patch({ tool: 'pen', selected: 'a', popover: 'a', frameDrawing: 'card' });
    expect(escapeStep(tab)).toBe('popover');
    expect(tab.getState()).toMatchObject({ popover: null, selected: 'a', tool: 'pen' });
    expect(escapeStep(tab)).toBe('selection');
    expect(tab.getState()).toMatchObject({ selected: null, tool: 'pen' });
    expect(escapeStep(tab)).toBe('tool');
    expect(tab.getState()).toMatchObject({ tool: 'select', frameDrawing: 'card' });
    expect(escapeStep(tab)).toBe('frame'); // Task 18 ends the drawing; the card stays marked until then
    expect(tab.getState().frameDrawing).toBe('card');
  });
  it('does nothing on a tab that has nothing to leave', () => {
    const tab = createAnnotateTab();
    expect(escapeStep(tab)).toBeNull();
    expect(tab.getState()).toMatchObject({ tool: 'select', selected: null, popover: null, frameDrawing: null });
  });
});

describe('the pop-over of the tab (spec 6.5)', () => {
  it('opening it selects the annotation, can ask for the note field\'s focus, and a draft is the tab\'s own', () => {
    const tab = createAnnotateTab();
    expect(tab.getState()).toMatchObject({ draft: null, popoverFocus: false });
    openPopover(tab, 'a', { focusNote: true });
    expect(tab.getState()).toMatchObject({ selected: 'a', popover: 'a', popoverFocus: true });
    openPopover(tab, 'b');
    expect(tab.getState()).toMatchObject({ selected: 'b', popover: 'b', popoverFocus: false });
  });
  it('closing it keeps the selection and lets go of the focus request; esc closes it first, then the selection (spec 5.4)', () => {
    const tab = createAnnotateTab();
    openPopover(tab, 'a', { focusNote: true });
    closePopover(tab);
    expect(tab.getState()).toMatchObject({ selected: 'a', popover: null, popoverFocus: false });
    openPopover(tab, 'a');
    expect(escapeStep(tab)).toBe('popover');
    expect(escapeStep(tab)).toBe('selection');
  });
});

describe('the notes pane\'s filter and a pen row\'s strokes (spec 8.2, N9b)', () => {
  it('a tab starts with no filter and no group; the filter is the tab\'s own and never saved', () => {
    const a = createAnnotateTab();
    expect(a.getState().paneFilter).toEqual({ kind: 'all', colors: new Set() });
    expect(a.getState().group).toBeNull();
    a.getState().patch({ paneFilter: { kind: 'note', colors: new Set([3]) } });
    expect(createAnnotateTab().getState().paneFilter.kind).toBe('all');
  });
  it('the group is let go whenever the selection is set another way, and kept by the patch that sets it', () => {
    const tab = createAnnotateTab();
    tab.getState().patch({ selected: 'a', group: ['a', 'b'] });
    expect(tab.getState().group).toEqual(['a', 'b']);
    tab.getState().patch({ popover: null });
    expect(tab.getState().group).toEqual(['a', 'b']);
    tab.getState().patch({ selected: 'b' });
    expect(tab.getState().group).toBeNull();
    tab.getState().patch({ selected: 'a', group: ['a', 'b'] });
    tab.getState().patch({ selected: null });
    expect(tab.getState().group).toBeNull();
  });
});
