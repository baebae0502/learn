import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loginShellPath, run, type DetectDeps } from './detect';
const made: string[] = [];

/** Every folder a test made: the only place a test may execute anything from. */

const roots: string[] = [];

const tempRoot = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-detect-'));
  made.push(d);
  roots.push(d);
  return d;
};

// Never created: the detector only names these, and the user data is not inside the home (so the login command is absolute).

const USERDATA = path.join(os.tmpdir(), `learn-detect-userdata-${process.pid}`);

const HOME = path.join(os.tmpdir(), `learn-detect-home-${process.pid}`);

roots.push(USERDATA, HOME);

afterEach(() => {
  runs.length = 0;
  for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  fs.rmSync(USERDATA, { recursive: true, force: true }); // the detector makes the Learn-only folder for --version
});

const PKG = '@agentclientprotocol/claude-agent-acp';

interface FakeLayout { cli?: string; cliOutput?: string; adapter?: string; outside?: boolean; nodeShebang?: boolean }

/** An npm-global-shaped install in a fresh folder; returns the folder to search. */

function fakeInstall(layout: FakeLayout): string {
  const root = tempRoot();
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  if (layout.cli !== undefined || layout.cliOutput !== undefined) {
    const file = path.join(bin, 'claude');
    const out = layout.cliOutput ?? `${layout.cli} (Claude Code)`;
    if (layout.nodeShebang) {
      // the interpreter is a fake script of its own, found only through PATH
      fs.writeFileSync(path.join(bin, 'node'), `#!/bin/sh\nprintf '%s\\n' '${out}'\n`, { mode: 0o755 });
      fs.writeFileSync(file, '#!/usr/bin/env node\n', { mode: 0o755 });
    } else fs.writeFileSync(file, `#!/bin/sh\nprintf '%s\\n' '${out}'\n`, { mode: 0o755 });
  }
  if (layout.adapter !== undefined) {
    const pkg = path.join(root, 'lib', 'node_modules', PKG);
    fs.mkdirSync(path.join(pkg, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: PKG, version: layout.adapter }));
    fs.writeFileSync(path.join(pkg, 'dist', 'index.js'), '');
    if (layout.outside) {
      const stray = path.join(root, 'stray.js');
      fs.writeFileSync(stray, '');
      fs.symlinkSync(stray, path.join(bin, 'claude-agent-acp'));
    } else fs.symlinkSync(path.join(pkg, 'dist', 'index.js'), path.join(bin, 'claude-agent-acp'));
  }
  return bin;
}

type Probe = 'ok' | 'login' | 'old' | 'failed';

const runs: Array<{ file: string; args: string[]; opts: Parameters<DetectDeps['run']>[2] }> = [];

function deps(o: Partial<DetectDeps> & { probe?: Probe } = {}): DetectDeps & { calls: string[] } {
  const calls: string[] = [];
  const { probe = 'ok', ...rest } = o;
  return {
    env: {}, home: HOME, platform: 'linux', searchPath: tempRoot(), loginShellAllowed: false,
    knownDirs: [],
    run: async (file, args, opts) => {
      if (!roots.some((r) => file.startsWith(r + path.sep))) throw new Error(`test refused to run ${file}`);
      calls.push(`run ${path.basename(file)}`);
      runs.push({ file, args, opts });
      return run(file, args, opts);
    },
    loginShellPath: async () => {
      calls.push('loginShell');
      return null;
    },
    probeLogin: async () => {
      calls.push('probe');
      return probe;
    },
    fakeAvailable: true, tutorHome: path.join(USERDATA, 'Tutor'),
    ...rest, calls,
  };
}



describe('run', () => {
  const script = (body: string) => {
    const file = path.join(tempRoot(), 'prog');
    fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    return file;
  };
  it('stops a program that outlasts its timeout', async () => {
    const started = Date.now();
    const out = await run(script('exec sleep 30'), [], { timeoutMs: 150, maxBytes: 4096 });
    expect(out.code).toBeNull();
    expect(Date.now() - started).toBeLessThan(10_000);
  });
});
