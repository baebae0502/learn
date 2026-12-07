import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { isE2E } from './deterministic';
import { registerQuitTrail } from './quit-trail';

const event = (defaultPrevented: boolean) => ({ defaultPrevented });

describe('the quit trail under E2E', () => {
  it('writes each before-quit as the handlers before it left it, then will-quit, quit with its code and the exit, each with the time since the start', () => {
    const app = new EventEmitter();
    const proc = Object.assign(new EventEmitter(), { uptime: () => 15.25 });
    const out: string[] = [];
    expect(registerQuitTrail(isE2E(false, { LEARN_E2E: '1' }), app, proc, (l) => out.push(l))).toBe(true);
    app.emit('before-quit', event(true));
    app.emit('before-quit', event(false));
    app.emit('will-quit', event(false));
    app.emit('quit', event(false), 0);
    proc.emit('exit', 0);
    expect(out).toEqual([
      '[quit] +15250ms before-quit called off\n',
      '[quit] +15250ms before-quit goes ahead\n',
      '[quit] +15250ms will-quit\n',
      '[quit] +15250ms quit exitCode=0\n',
      '[quit] +15250ms exit code=0\n',
    ]);
  });

  it('registers nothing in production, nor without the E2E switch', () => {
    for (const e2e of [isE2E(true, { LEARN_E2E: '1' }), isE2E(false, {})]) {
      const app = new EventEmitter();
      const proc = Object.assign(new EventEmitter(), { uptime: () => 1 });
      expect(registerQuitTrail(e2e, app, proc, () => {})).toBe(false);
      expect(app.eventNames()).toEqual([]);
      expect(proc.eventNames()).toEqual([]);
    }
  });
});
