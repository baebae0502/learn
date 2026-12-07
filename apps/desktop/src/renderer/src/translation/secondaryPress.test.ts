import { describe, expect, it } from 'vitest';
import { PRESS_GRACE_MS, createSecondaryPress, isContextPress } from './secondaryPress';

describe('a press that is not the primary one (a right-click, on the Mac a ctrl+click)', () => {
  it('is a context press with any other button, and with ctrl on the primary button on the Mac only', () => {
    expect(isContextPress({ button: 2, ctrlKey: false }, 'linux')).toBe(true);
    expect(isContextPress({ button: 1, ctrlKey: false }, 'darwin')).toBe(true);
    expect(isContextPress({ button: 0, ctrlKey: false }, 'darwin')).toBe(false);
    expect(isContextPress({ button: 0, ctrlKey: true }, 'darwin')).toBe(true);
    expect(isContextPress({ button: 0, ctrlKey: true }, 'linux')).toBe(false); // ctrl-click extends a selection there
    expect(isContextPress({ button: 0, ctrlKey: true }, 'win32')).toBe(false);
  });
  it('stays live from its press until its release and a short grace after it: nothing else ends it, a key pressed meanwhile least', () => {
    const p = createSecondaryPress();
    expect(p.isLive(0)).toBe(false);
    expect(p.down({ button: 2, ctrlKey: false }, 'darwin')).toBe(true);
    expect(p.isLive(5_000), 'held as long as the press is down').toBe(true);
    expect(p.up(10_000), 'its release says it was one').toBe(true);
    expect(p.isLive(10_000 + PRESS_GRACE_MS - 1), 'the selection changes it queued come inside the grace').toBe(true);
    expect(p.isLive(10_000 + PRESS_GRACE_MS)).toBe(false);
    expect(p.up(20_000), 'a release of a primary press is none').toBe(false);
    expect(p.isLive(20_001)).toBe(false);
  });
  it('a ctrl+click is live on the Mac; a primary press ends a press whose release never came (the native menu swallowed it); a keyboard pick ends it too', () => {
    const p = createSecondaryPress();
    p.down({ button: 0, ctrlKey: true }, 'darwin');
    expect(p.isLive(1)).toBe(true);
    expect(p.down({ button: 0, ctrlKey: false }, 'darwin')).toBe(false);
    expect(p.isLive(2)).toBe(false);
    p.down({ button: 0, ctrlKey: true }, 'linux');
    expect(p.isLive(3)).toBe(false);
    p.down({ button: 2, ctrlKey: false }, 'linux');
    p.end();
    expect(p.isLive(4)).toBe(false);
    p.down({ button: 2, ctrlKey: false }, 'linux');
    p.up(5);
    p.end();
    expect(p.isLive(6)).toBe(false);
  });
});
