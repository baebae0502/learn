import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BrowserWindow } from 'electron';
/** The page's height changes, as main's ResizeObserver call would report them (one pending call at a time). */

let heightChanged: ((height: number) => void) | null = null;

/** The page's `document.fonts.ready` (already loaded unless a test holds it). */

let fontsLoaded: Promise<boolean> = Promise.resolve(true);

/** A BrowserWindow stand-in: records what the settings window does with it. The page is 412 px tall. */

class FakeWindow extends EventEmitter {
  static all: FakeWindow[] = [];
  static nextId = 500;
  destroyed = false;
  shown = false;
  focused = 0;
  contentSize: [number, number];
  /** Whether the last content-size change asked AppKit to animate it. */
  animated = false;
  position: [number, number] | null = null;
  url = '';
  /** The page's own events (render-process-gone, did-fail-load). */
  readonly pageEvents = new EventEmitter();
  crashed = false;
  /** Set by a test: what the next script run does instead of answering (a renderer that died mid-call). */
  failScripts: Error | null = null;
  readonly webContents = {
    id: FakeWindow.nextId++,
    once: vi.fn(),
    on: (event: string, fn: (...args: unknown[]) => void) => void this.pageEvents.on(event, fn),
    isCrashed: () => this.crashed,
    setBackgroundThrottling: vi.fn(),
    isDestroyed: () => this.destroyed,
    send: vi.fn(),
    executeJavaScript: (script: string) =>
      this.failScripts
        ? Promise.reject(this.failScripts)
        : script.includes('ResizeObserver')
        ? new Promise<number>((resolve) => void (heightChanged = resolve))
        : script.includes('document.fonts')
          ? fontsLoaded
          : Promise.resolve(script.includes('getBoundingClientRect') ? 412 : undefined),
  };
  constructor(readonly options: Record<string, unknown>) {
    super();
    this.contentSize = [options['width'] as number, options['height'] as number];
    FakeWindow.all.push(this);
  }
  isDestroyed = () => this.destroyed;
  isFocused = () => this.focused > 0;
  isFullScreen = () => false;
  setContentSize = (w: number, h: number, animate = false) => {
    this.contentSize = [w, h];
    this.animated = animate;
  };
  getContentSize = (): [number, number] => this.contentSize;
  setPosition = (x: number, y: number) => void (this.position = [x, y]);
  /** The frame: the content plus a 28 pt title bar. */
  getBounds = () => ({ x: this.position?.[0] ?? 0, y: this.position?.[1] ?? 0, width: this.contentSize[0], height: this.contentSize[1] + 28 });
  /** The colours set after creation, with whether the window was already on screen. */
  backgrounds: { colour: string; shownThen: boolean }[] = [];
  setBackgroundColor = (colour: string) => void this.backgrounds.push({ colour, shownThen: this.shown });
  show = () => void (this.shown = true);
  hide = () => {
    this.shown = false;
    this.events.push('hide');
  };
  isVisible = () => this.shown;
  /** What happened to the window, in order (hide, close). */
  events: string[] = [];
  focus = () => void this.focused++;
  loadURL = async (url: string) => void (this.url = url);
  destroy = () => {
    this.events.push('destroyed');
    this.destroyed = true;
    this.emit('closed');
  };
  close = () => {
    this.emit('close', { preventDefault: () => {} });
    this.events.push('torn down');
    this.destroyed = true;
    this.emit('closed');
  };
}

/** The display every frame lands on (tests change it). */

const display = { workArea: { x: 0, y: 25, width: 1920, height: 1150 } };

const nativeTheme = { shouldUseDarkColors: true };

vi.mock('electron', () => ({ BrowserWindow: FakeWindow, nativeTheme, screen: { getDisplayMatching: () => display } }));

const { SETTINGS_WIDTH, createSettingsWindow, settingsContentHeight, settingsPosition } = await import('./settings-window');

const MAIN = { isDestroyed: () => false, getBounds: () => ({ x: 100, y: 40, width: 1440, height: 900 }) } as unknown as BrowserWindow;

const host = (main: BrowserWindow | null = MAIN) => createSettingsWindow({ preload: '/p.cjs', url: () => 'learn://app/index.html?window=settings', main: () => main });

async function ready(w: FakeWindow): Promise<void> {
  w.emit('ready-to-show');
  for (let i = 0; i < 5 && !w.shown; i++) await new Promise((r) => setTimeout(r, 0));
}

beforeEach(() => {
  FakeWindow.all = [];
  nativeTheme.shouldUseDarkColors = true;
  fontsLoaded = Promise.resolve(true);
});


describe('the settings window and its fonts (T13-m6)', () => {
  it('is shown after at most 300 ms when a font never loads', async () => {
    fontsLoaded = new Promise<boolean>(() => {});
    const w = host().open() as unknown as FakeWindow;
    const t0 = Date.now();
    await ready(w);
    expect(w.shown).toBe(false);
    await new Promise((r) => setTimeout(r, 340));
    await ready(w);
    expect(w.shown).toBe(true);
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});
