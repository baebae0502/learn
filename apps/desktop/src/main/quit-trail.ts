/**
 * E2E only: the quit's steps on stderr (a test's main.log), each with the time since the process started — every before-quit as
 * the handlers registered before this one left it (called off, or going ahead), will-quit, quit with its exit code, and the
 * process's exit. Registered after the other before-quit handlers. A test whose close is slow then shows how far main got: on Mac
 * run 47799817672, from 12:28:58 on, every main lived until about 15 s after its start whatever its test did, and its log said
 * nothing after the close began. Production registers nothing.
 */
export interface QuitTrailApp {
  on(event: 'before-quit' | 'will-quit', listener: (event: { readonly defaultPrevented: boolean }) => void): unknown;
  on(event: 'quit', listener: (event: unknown, exitCode: number) => void): unknown;
}

export interface QuitTrailProcess {
  on(event: 'exit', listener: (code: number) => void): unknown;
  uptime(): number;
}

export function registerQuitTrail(e2e: boolean, app: QuitTrailApp, proc: QuitTrailProcess, write: (line: string) => void): boolean {
  if (!e2e) return false;
  const line = (what: string): void => write(`[quit] +${Math.round(proc.uptime() * 1000)}ms ${what}\n`);
  app.on('before-quit', (event) => line(`before-quit ${event.defaultPrevented ? 'called off' : 'goes ahead'}`));
  app.on('will-quit', () => line('will-quit'));
  app.on('quit', (_event, exitCode) => line(`quit exitCode=${exitCode}`));
  proc.on('exit', (code) => line(`exit code=${code}`));
  return true;
}
