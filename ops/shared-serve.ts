// One `moga serve` for a MOGA home: how it is held, found and started (docs/decisions/shared-serve.md#life).
// The serve holds <home>/serve.lock for as long as its process lives, a lock the system releases however the process
// ends, and only the holder writes <home>/serve.json beside it. A program that wants a serve reads that file and asks
// the address in it. When nothing answers and the lock is free there is none, and the program starts one, which goes on
// without it. A file left by a dead serve is known by the lock being free. Who the serve is for, and when it leaves,
// is server/shared-serve.ts's.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { parseServe, sameServe, serves, type ServeInfo } from '../core/serve-info.ts';
import { home } from './home.ts';
import { holdFile } from './process-lock.ts';
import { writeFileAtomic } from './write-atomic.ts';

const infoFile = () => path.join(home(), 'serve.json');
const logFile = () => path.join(home(), 'serve.log');
/** How long a serve that lives is waited for before the caller is told that it does not answer. */
const ANSWER_MS = 60_000;

export type Held = { publish(info: ServeInfo): void; release(): void };

/** Takes the home's serve for this process, or answers null when another process has it. */
export function takeServe(): Held | null {
  const free = holdFile(path.join(home(), 'serve.lock'));
  return (
    free && {
      publish: (info) => writeFileAtomic(infoFile(), JSON.stringify(info, null, 2) + '\n', { mode: 0o600 }),
      release: () => {
        fs.rmSync(infoFile(), { force: true });
        free();
      },
    }
  );
}

/** Whether no process holds the home's serve. */
function noneLives(): boolean {
  const held = takeServe();
  held?.release();
  return !!held;
}

/** A request to the serve at `url`, straight to this computer: a proxy named in the environment is not asked. */
export function askServe(method: 'GET' | 'POST', url: string, body?: object, timeout = 5000): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, agent: new http.Agent(), timeout, headers: body ? { 'content-type': 'application/json' } : {} }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (d: string) => (text += d));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('no answer')));
    req.on('error', reject);
    req.end(body && JSON.stringify(body));
  });
}

/** The serve the file names, if it is the one that answers there. */
async function answering(): Promise<ServeInfo | null> {
  try {
    const info = parseServe(fs.readFileSync(infoFile(), 'utf8'));
    if (!info) return null;
    const said = parseServe((await askServe('GET', `${info.url}/api/serve`)).text);
    return said && sameServe(said, info) ? said : null;
  } catch {
    // no file, or nothing at the address
    return null;
  }
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The serve of this home, for a program of `version`, or null when none lives. An older one is asked to hand over and
 * waited for, through the jobs it still has (`waiting` hears how many). */
export async function findServe(version: string, waiting: (jobs: number) => void = () => {}): Promise<ServeInfo | null> {
  let heard = Date.now();
  for (;;) {
    const there = await answering();
    if (there && serves(there, version)) return there;
    if (there) {
      heard = Date.now();
      const r = await askServe('POST', `${there.url}/api/serve/handover`, { version }).catch(() => null);
      if (r?.status === 200) waiting((JSON.parse(r.text) as { jobs: number }).jobs);
      // newer than this program, and no protocol in common
      else if (r?.status === 409)
        throw new Error(`MOGA ${there.version} is running here and MOGA ${version} cannot work with it: update this one, or quit the other first`);
      await pause(500);
    } else if (noneLives()) return null;
    else if (Date.now() - heard > ANSWER_MS) throw new Error(`the MOGA running in ${home()} does not answer`);
    // one that is starting has not written its file yet, one that is leaving has taken its file away
    else await pause(100);
  }
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Takes the home's serve for this process, or answers the one that lives instead: `takeServe` and `findServe` until one
 * of them has an answer, since a program that only looks holds the lock for a moment too. */
export async function takeOrFind(version: string, waiting?: (jobs: number) => void): Promise<{ held: Held } | { there: ServeInfo }> {
  for (;;) {
    const there = await findServe(version, waiting);
    if (there) return { there };
    const held = takeServe();
    if (held) return { held };
  }
}

/** Starts `node <args>` as a process of its own, which outlives this one, and answers its pid. */
async function startAlone(args: string[], log: string): Promise<number> {
  if (process.platform !== 'win32') {
    const out = fs.openSync(log, 'a');
    const child = spawn(process.execPath, args, { cwd: home(), detached: true, stdio: ['ignore', out, out] });
    fs.closeSync(out);
    await new Promise((ok, fail) => child.once('spawn', ok as () => void).once('error', fail));
    child.unref();
    return child.pid!;
  }
  // On Windows a detached process has no console, and each console program it starts (ffmpeg, git) would open a window.
  // Start-Process gives it a hidden console of its own, which they share.
  const quoted = (s: string) => `'${s.replace(/'/g, "''")}'`;
  const line = args.map((a) => `"${a}"`).join(' ');
  const script = `$ErrorActionPreference = 'Stop'
(Start-Process -FilePath ${quoted(process.execPath)} -ArgumentList ${quoted(line)} -WorkingDirectory ${quoted(home())} -WindowStyle Hidden -RedirectStandardOutput ${quoted(log)} -RedirectStandardError ${quoted(log + '.err')} -PassThru).Id`;
  const ps = spawn('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let said = '';
  let wrong = '';
  ps.stderr.on('data', (d) => (wrong += d));
  return new Promise((ok, fail) => {
    // the serve holds the pipe open, so the pid is taken as it comes and the end of the pipe is not waited for
    ps.stdout.on('data', (d) => {
      const pid = /^\s*(\d+)\s*[\r\n]/.exec((said += d))?.[1];
      if (!pid) return;
      ps.stdout.destroy();
      ps.stderr.destroy();
      ps.unref();
      ok(Number(pid));
    });
    ps.once('error', fail).once('exit', (code) => code && fail(new Error(`could not start MOGA: ${wrong.trim() || `exit ${code}`}`)));
  });
}

/** The end of what a serve that did not start said. */
const lastWords = () =>
  [logFile(), logFile() + '.err']
    .flatMap((f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').slice(-6) : []))
    .join('\n')
    .trim();

/** The home's serve, started when there is none, with `args` for `moga serve`. `ours`: it was started here. */
export async function wantServe(version: string, args: string[], waiting?: (jobs: number) => void): Promise<ServeInfo & { ours: boolean }> {
  for (;;) {
    const there = await findServe(version, waiting);
    if (there) return { ...there, ours: false };
    fs.mkdirSync(home(), { recursive: true });
    for (const f of [logFile(), logFile() + '.err']) if (fs.existsSync(f)) fs.truncateSync(f);
    const pid = await startAlone([process.argv[1]!, 'serve', '--leave-when-idle', ...args], logFile());
    const until = Date.now() + ANSWER_MS;
    while (alive(pid)) {
      const up = await answering();
      if (up) return { ...up, ours: up.pid === pid };
      if (Date.now() > until) throw new Error(lastWords() || 'MOGA did not answer within a minute');
      await pause(50);
    }
    // it ended: another program's took the lock first, or it could not start
    if (!(await answering()) && noneLives()) throw new Error(lastWords() || 'MOGA ended as it started');
  }
}
