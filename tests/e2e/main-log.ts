import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';

/** The file a launch's main log goes to in `dir`: main.log, then main-2.log, main-3.log… for a test's later launches. */
export function nextLogFile(dir: string): string {
  let file = path.join(dir, 'main.log');
  for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `main-${n}.log`);
  return file;
}

/** The longest part of a line kept waiting for its end: a stream that never ends its line is written in pieces this long. */
export const LINE_MAX = 64 * 1024;

/**
 * One stream's chunks as whole lines, each stamped with the time it came and the stream's tag; a line split across chunks
 * waits for its end (up to LINE_MAX characters), and a character split across chunks is put back together.
 */
export function lineStamper(tag: string, write: (text: string) => void, now: () => Date = () => new Date()): { data(chunk: Buffer | string): void; end(): void } {
  const decoder = new StringDecoder('utf8');
  let rest = '';
  const stamp = (lines: string[]): void => {
    if (lines.length === 0) return;
    const at = now().toISOString();
    write(lines.map((line) => `${at} ${tag} ${line}\n`).join(''));
  };
  return {
    data(chunk) {
      const lines = (rest + (typeof chunk === 'string' ? chunk : decoder.write(chunk))).split('\n');
      rest = lines.pop() ?? '';
      if (rest.length > LINE_MAX) {
        lines.push(rest);
        rest = '';
      }
      stamp(lines.map((line) => line.replace(/\r$/, '')));
    },
    end() {
      const last = rest + decoder.end();
      rest = '';
      if (last !== '') stamp([last]);
    },
  };
}

export interface LoggedProcess {
  readonly pid?: number | undefined;
  readonly stdout: NodeJS.ReadableStream | null;
  readonly stderr: NodeJS.ReadableStream | null;
  once(event: 'close', listener: () => void): unknown;
}

/**
 * Keeps the Electron main process's stdout and stderr in `file` from now on, line by line. The writes are synchronous: a
 * test that hangs until its worker is stopped still leaves every line main printed. What main printed before the call
 * (while Playwright was still starting it) is not there. A file that cannot be written is given up quietly: the log is
 * evidence, never a reason for a test to fail.
 */
export function keepMainLog(child: LoggedProcess, file: string): void {
  let fd: number | null = null;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fd = fs.openSync(file, 'a');
  } catch {
    return;
  }
  // Nothing may throw out of a stream's 'data' or 'close' listener: it would be an uncaught error in the test's worker.
  const close = (): void => {
    if (fd === null) return;
    try {
      fs.closeSync(fd);
    } catch {
      // Closed or gone already.
    }
    fd = null;
  };
  const write = (text: string): void => {
    if (fd === null) return;
    try {
      fs.writeSync(fd, text);
    } catch {
      close();
    }
  };
  write(`${new Date().toISOString()} --- main pid ${child.pid ?? '?'}: its stdout (out) and stderr (err) from here on\n`);
  const out = lineStamper('out', write);
  const err = lineStamper('err', write);
  child.stdout?.on('data', out.data);
  child.stderr?.on('data', err.data);
  child.once('close', () => {
    out.end();
    err.end();
    close();
  });
}

/** Runs a command on its own, given up after `timeoutMs`; `done` gets its stdout (empty when it failed). */
export type Runner = (cmd: string, args: string[], timeoutMs: number, done: (stdout: string) => void) => void;

const runDetached: Runner = (cmd, args, timeoutMs, done) => {
  try {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (_error, stdout) => done(String(stdout ?? '')));
  } catch {
    done('');
  }
};

/**
 * macOS: a close still going after `afterMs` leaves what it looked like beside the launch's main log — the process list
 * (<log>.close-ps.txt, each line cut at 300 characters) and a 2 s sample of the main process's threads (<log>.close-sample.txt).
 * On Mac run 47799817672, from 12:28:58 on, every app lived until about 15 s after its start whatever its test did, and its
 * log said nothing after the close began; a close past the wait now shows where main stood. Nothing waits for the commands,
 * and each is given up after its timeout. Elsewhere, or without a pid, nothing is done. Returns the cancel for a close that ended.
 */
export function watchSlowClose(pid: number | undefined, logFile: string, o: { afterMs: number; platform?: NodeJS.Platform; run?: Runner }): () => void {
  if ((o.platform ?? process.platform) !== 'darwin' || pid === undefined) return () => {};
  const run = o.run ?? runDetached;
  const base = logFile.replace(/\.log$/, '');
  const timer = setTimeout(() => {
    run('ps', ['-axo', 'pid,ppid,pgid,stat,etime,pcpu,rss,command'], 10_000, (stdout) => {
      try {
        fs.writeFileSync(`${base}.close-ps.txt`, stdout.split('\n').map((line) => line.slice(0, 300)).join('\n'));
      } catch {
        // The evidence is given up quietly, as the log is.
      }
    });
    run('/usr/bin/sample', [String(pid), '2', '-mayDie', '-file', `${base}.close-sample.txt`], 15_000, () => {});
  }, o.afterMs);
  timer.unref?.();
  return () => clearTimeout(timer);
}

/** The main log's last line: how long the close took and how the process ended. */
export function closedLine(ms: number, code: number | null, signal: string | null, at: Date = new Date()): string {
  return `${at.toISOString()} --- closed after ${ms} ms: exit code ${code ?? 'none'}, signal ${signal ?? 'none'}\n`;
}
