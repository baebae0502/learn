import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LINE_MAX, closedLine, keepMainLog, lineStamper, nextLogFile, watchSlowClose } from './main-log';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-main-log-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const AT = new Date('2026-11-10T01:02:03.004Z');

describe('nextLogFile', () => {
  it('main.log first, then main-2.log, main-3.log for the same test\'s later launches', () => {
    expect(nextLogFile(dir)).toBe(path.join(dir, 'main.log'));
    fs.writeFileSync(path.join(dir, 'main.log'), '');
    expect(nextLogFile(dir)).toBe(path.join(dir, 'main-2.log'));
    fs.writeFileSync(path.join(dir, 'main-2.log'), '');
    expect(nextLogFile(dir)).toBe(path.join(dir, 'main-3.log'));
  });
});

describe('lineStamper', () => {
  it('writes whole lines stamped with the time and the stream; a line split across chunks waits for its end', () => {
    const out: string[] = [];
    const s = lineStamper('err', (t) => void out.push(t), () => AT);
    s.data(Buffer.from('[text] the body text loop st'));
    expect(out).toEqual([]);
    s.data(Buffer.from('opped: INTERNAL\r\nsecond\nthi'));
    s.end();
    expect(out.join('')).toBe(
      `${AT.toISOString()} err [text] the body text loop stopped: INTERNAL\n${AT.toISOString()} err second\n${AT.toISOString()} err thi\n`,
    );
  });

  it('a line that never ends is written in pieces of LINE_MAX characters, not kept waiting for ever', () => {
    const out: string[] = [];
    const s = lineStamper('out', (t) => void out.push(t), () => AT);
    s.data('x'.repeat(LINE_MAX));
    expect(out).toEqual([]); // at the limit it still waits
    s.data('yz');
    expect(out).toEqual([`${AT.toISOString()} out ${'x'.repeat(LINE_MAX)}yz\n`]);
    s.data('tail\n');
    expect(out[1]).toBe(`${AT.toISOString()} out tail\n`);
  });

  it('puts a character split across chunks back together', () => {
    const out: string[] = [];
    const s = lineStamper('out', (t) => void out.push(t), () => AT);
    const bytes = Buffer.from('본문\n');
    s.data(bytes.subarray(0, 2));
    s.data(bytes.subarray(2));
    expect(out.join('')).toBe(`${AT.toISOString()} out 본문\n`);
  });
});

describe('keepMainLog', () => {
  it('keeps both streams in the file as they come, and closes it when the process has closed', () => {
    const child = Object.assign(new EventEmitter(), { pid: 42, stdout: new PassThrough(), stderr: new PassThrough() });
    const file = path.join(dir, 'nested', 'main.log');
    keepMainLog(child, file);
    child.stdout.write('ready\n');
    child.stderr.write('[check] the startup check failed: INTERNAL\n');
    // Written at once, before the process has ended: a hung test still leaves the lines.
    const now = fs.readFileSync(file, 'utf8');
    expect(now).toMatch(/^\S+ --- main pid 42: /);
    expect(now).toMatch(/\n\S+ out ready\n/);
    expect(now).toMatch(/\n\S+ err \[check\] the startup check failed: INTERNAL\n$/);
    child.stdout.write('last words');
    child.emit('close');
    expect(fs.readFileSync(file, 'utf8')).toMatch(/\n\S+ out last words\n$/);
  });

  it('a write that fails, and a close that fails after it, are given up without throwing out of the stream\'s listeners', () => {
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
    const file = path.join(dir, 'main.log');
    keepMainLog(child, file);
    const realClose = fs.closeSync;
    const write = vi.spyOn(fs, 'writeSync').mockImplementation(() => {
      throw Object.assign(new Error('no space'), { code: 'ENOSPC' });
    });
    const close = vi.spyOn(fs, 'closeSync').mockImplementation((fd) => {
      realClose(fd);
      throw Object.assign(new Error('bad fd'), { code: 'EBADF' });
    });
    try {
      expect(() => child.stdout.write('lost\n')).not.toThrow();
      expect(close).toHaveBeenCalledTimes(1);
      expect(() => child.stderr.write('also lost\n')).not.toThrow();
      expect(() => child.emit('close')).not.toThrow();
      expect(write).toHaveBeenCalledTimes(1); // given up after the first failure
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      write.mockRestore();
      close.mockRestore();
    }
  });

  it('a file that cannot be made is given up without throwing', () => {
    const blocker = path.join(dir, 'a-file');
    fs.writeFileSync(blocker, '');
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: null });
    expect(() => keepMainLog(child, path.join(blocker, 'main.log'))).not.toThrow();
    child.stdout.write('x\n');
    child.emit('close');
  });
});

describe('watchSlowClose', () => {
  it('on macOS, a close still going after the wait writes the process list and a sample of main beside the log; one that ends first writes nothing', () => {
    vi.useFakeTimers();
    try {
      const log = path.join(dir, 'main-2.log');
      const runs: Array<{ cmd: string; args: string[]; timeoutMs: number }> = [];
      const run = (cmd: string, args: string[], timeoutMs: number, done: (stdout: string) => void) => {
        runs.push({ cmd, args, timeoutMs });
        if (cmd === 'ps') done(`  PID  PPID COMMAND\n  42     1 ${'x'.repeat(400)}\n`);
      };
      const slow = watchSlowClose(42, log, { afterMs: 5_000, platform: 'darwin', run });
      vi.advanceTimersByTime(4_999);
      expect(runs).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(runs.map((r) => r.cmd)).toEqual(['ps', '/usr/bin/sample']);
      expect(runs[0]!.args).toEqual(['-axo', 'pid,ppid,pgid,stat,etime,pcpu,rss,command']);
      expect(runs[1]!.args).toEqual(['42', '2', '-mayDie', '-file', path.join(dir, 'main-2.close-sample.txt')]);
      expect(runs.every((r) => r.timeoutMs > 0)).toBe(true);
      const ps = fs.readFileSync(path.join(dir, 'main-2.close-ps.txt'), 'utf8').split('\n');
      expect(ps[0]).toBe('  PID  PPID COMMAND');
      expect(ps[1]).toHaveLength(300); // a long command line is cut
      slow();

      runs.length = 0;
      const quick = watchSlowClose(43, path.join(dir, 'main.log'), { afterMs: 5_000, platform: 'darwin', run });
      quick();
      vi.advanceTimersByTime(10_000);
      expect(runs).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does nothing off macOS or without a pid', () => {
    vi.useFakeTimers();
    try {
      const runs: string[] = [];
      const run = (cmd: string) => void runs.push(cmd);
      watchSlowClose(42, path.join(dir, 'main.log'), { afterMs: 10, platform: 'linux', run });
      watchSlowClose(undefined, path.join(dir, 'main.log'), { afterMs: 10, platform: 'darwin', run });
      vi.advanceTimersByTime(100);
      expect(runs).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('closedLine', () => {
  it('says how long the close took and how the process ended', () => {
    expect(closedLine(12_345, 0, null, AT)).toBe('2026-11-10T01:02:03.004Z --- closed after 12345 ms: exit code 0, signal none\n');
    expect(closedLine(10_002, null, 'SIGKILL', AT)).toBe('2026-11-10T01:02:03.004Z --- closed after 10002 ms: exit code none, signal SIGKILL\n');
  });
});
