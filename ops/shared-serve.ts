// One `moga serve` for a MOGA home: how it is held, found and started (docs/decisions/shared-serve.md#life).
// The serve holds <home>/serve/serve.lock for as long as its process lives, a lock the system releases however the process
// ends, and only the holder writes <home>/serve/serve.json beside it. A program that wants a serve reads that file and asks
// the address in it. When nothing answers and the lock is free there is none, and the program starts one, which goes on
// without it. A file left by a dead serve is known by the lock being free. Who the serve is for, and when it leaves,
// is server/shared-serve.ts's.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import { parseServe, sameServe, serves, speaks, type ServeInfo } from '../core/serve-info.ts';
import { home } from './home.ts';
import { holdFile } from './process-lock.ts';
import { writeFileAtomic } from './write-atomic.ts';

// a folder of its own, since the desktop app may read all of it: beside it lie what it may not, the Hub's session among them
const file = (name: string) => path.join(home(), 'serve', name);
const infoFile = () => file('serve.json');
const logFile = () => file('serve.log');
/** How long a serve that lives is waited for before the caller is told that it does not answer. */
const ANSWER_MS = 60_000;

export type Held = {
  publish(info: ServeInfo): void;
  /** whether a program that looks for it still can find it: not once the home was removed */
  found(): boolean;
  release(): void;
};

/** Takes the home's serve for this process, or answers null when another process has it. */
export function takeServe(): Held | null {
  const free = holdFile(file('serve.lock'));
  return (
    free && {
      publish: (info) => writeFileAtomic(infoFile(), JSON.stringify(info, null, 2) + '\n', { mode: 0o600 }),
      found: () => fs.existsSync(infoFile()),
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
 * waited for, through the jobs it still has (`waiting` hears how many). A program that uses nothing of the serve's but its
 * protocol says no version: any that speaks it will do. */
export async function findServe(version: string | null, waiting: (jobs: number) => void = () => {}): Promise<ServeInfo | null> {
  let heard = Date.now();
  for (;;) {
    const there = await answering();
    if (there && (version ? serves(there, version) : speaks(there.protocols))) return there;
    if (there && !version) throw new Error(`MOGA ${there.version} is running here and does not speak this one's protocol: update the older of the two`);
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

/** Node's options for a serve that a program starts: V8's young generation at half its default limit. It grows to three
 * times the limit in a burst of work (a project opening) and keeps that, nearly empty, until V8 collects at idle, 10 to
 * 30 s later. A serve lives all day and leaves the heavy work to other processes: with half it holds less after such a
 * burst and opens and renders in the same time; with a quarter it opens more slowly (measured in #2526). */
const SERVE_NODE = ['--max-semi-space-size=8'];

/** Starts `node <args>` as a process of its own, which outlives this one and holds nothing of it, and answers its pid. */
async function startAlone(args: string[]): Promise<number> {
  if (process.platform !== 'win32') {
    const child = spawn(process.execPath, args, { cwd: home(), detached: true, stdio: 'ignore' });
    await new Promise((ok, fail) => child.once('spawn', ok as () => void).once('error', fail));
    child.unref();
    return child.pid!;
  }
  // On Windows a detached process has no console, and each console program it starts (ffmpeg, git) would open a window.
  // Start-Process gives it a hidden console of its own, which they share. It is told of no output to redirect: with one,
  // the serve is given every handle its starters could pass on, the desktop app's own output among them, and whoever
  // reads that would wait for the serve to end.
  const quoted = (s: string) => `'${s.replace(/'/g, "''")}'`;
  const line = args.map((a) => `"${a}"`).join(' ');
  const script = `$ErrorActionPreference = 'Stop'
(Start-Process -FilePath ${quoted(process.execPath)} -ArgumentList ${quoted(line)} -WorkingDirectory ${quoted(home())} -WindowStyle Hidden -PassThru).Id`;
  const powershell = ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
  const { stdout } = await promisify(execFile)('powershell', powershell, { windowsHide: true });
  return Number(stdout);
}

/** Has this process, a serve that a program started, keep what it prints in <home>/serve/serve.log: nobody else hears it. Only
 * the serve that holds the home writes there, so one that found another running leaves its log alone. */
export function keepLog(): void {
  const log = fs.openSync(logFile(), 'w');
  const keep = (text: string | Uint8Array) => {
    fs.writeFileSync(log, text);
    return true;
  };
  process.stdout.write = keep;
  process.stderr.write = keep;
  // what ends it goes last, on a line of its own, for the program that waits for it to start (lastWords)
  process.on('uncaughtExceptionMonitor', (e) => keep(`${e.stack}\n${e.message.replace(/\s*\n\s*/g, ' ')}\n`));
}

/** Why a serve started at `since` or later ended, by the last line it wrote; empty when none wrote. */
function lastWords(since: number): string {
  const written = fs.statSync(logFile(), { throwIfNoEntry: false })?.mtimeMs ?? 0;
  return written < since ? '' : fs.readFileSync(logFile(), 'utf8').trim().split('\n').at(-1)!;
}

/** The home's serve, started when there is none, with `args` for `moga serve`. `ours`: it was started here. */
export async function wantServe(version: string | null, args: string[], waiting?: (jobs: number) => void): Promise<ServeInfo & { ours: boolean }> {
  let killed = false;
  for (;;) {
    const there = await findServe(version, waiting);
    if (there) return { ...there, ours: false };
    fs.mkdirSync(home(), { recursive: true });
    const since = Date.now();
    const pid = await startAlone([...SERVE_NODE, process.argv[1]!, 'serve', '--leave-when-idle', ...args]);
    while (alive(pid)) {
      const up = await answering();
      if (up) return { ...up, ours: up.pid === pid };
      if (Date.now() - since > ANSWER_MS) throw new Error(lastWords(since) || 'MOGA did not answer within a minute');
      await pause(50);
    }
    // it ended: another program's took the lock first, or it could not start, which it says. One that says nothing was
    // killed, as any serve can be, and the next is started; twice in a row is no accident
    if ((await answering()) || !noneLives()) continue;
    const why = lastWords(since);
    if (why || killed) throw new Error(why || 'MOGA was ended as it started');
    killed = true;
  }
}
