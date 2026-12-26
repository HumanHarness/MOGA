// MOGA itself, inside the desktop app. The Studio works on what `moga serve` serves; the released app carries that
// server (Node, MOGA's bundled CLI and its packages, ffmpeg, moga-gpu and the CEF its <Html> pages draw with: engine/engine-<n>.tar.gz, slices of one archive under the 64 MiB an asset
// may be, which `scripts/engine-build.ts` writes for each OS and architecture). One `moga serve` runs for a MOGA home
// (docs/decisions/shared-serve.md#life): the app reads its file and uses it when it is no older than the app, whoever
// started it, and otherwise has its own MOGA start one, or take over from the older one. The archive is unpacked once
// per app version into the app's data directory, and the server runs through the person's login shell so it finds what
// they installed (Claude Code, Codex) as it would in a terminal. It is not the app's child: it goes on for whoever else
// uses it, and leaves with the app when nobody does, which it knows by the stream the app holds open (`stay`).
// A build from source ships empty parts and starts nothing: run `pnpm serve` beside it.
import { platform, signal, Storage } from 'nsh';
import { exists, mkdir, readdir, unlink, writeFile } from 'fs/promises';
import proc, { run } from 'process';
import part0 from '../engine/engine-0.tar.gz?url';
import part1 from '../engine/engine-1.tar.gz?url';
import part2 from '../engine/engine-2.tar.gz?url';
import part3 from '../engine/engine-3.tar.gz?url';
import part4 from '../engine/engine-4.tar.gz?url';
import part5 from '../engine/engine-5.tar.gz?url';
import part6 from '../engine/engine-6.tar.gz?url';
import part7 from '../engine/engine-7.tar.gz?url';
import part8 from '../engine/engine-8.tar.gz?url';
import part9 from '../engine/engine-9.tar.gz?url';
import part10 from '../engine/engine-10.tar.gz?url';
import part11 from '../engine/engine-11.tar.gz?url';
import sizeUrl from '../engine/engine-size.txt?url';
import { note } from '../log';
import { parseServe, sameServe, SERVE_ANSWER_MS, SERVE_ASK_MS, serveArgs, serves, withoutKey, type ServeInfo } from '../../core/serve-info.ts';
import { server, SERVED, WEB } from '../api';
import { VERSION } from './changelog';
import { engineReady, inApp } from '../in-app';

export type EngineState = 'idle' | 'unpacking' | 'starting' | 'running' | 'failed';
/** Where starting the app's own MOGA is: idle until it is needed, failed with `engineProblem` saying why. */
export const engineState = signal<EngineState>('idle');
export const engineProblem = signal('');
/** What the lock's progress line shows while MOGA starts: the step (`files`: the app's parts written out; `unpack`:
 * tar; `boot`: the server starting; `handover`: an older MOGA finishing its work first), how far a countable step is (0..1, null when it can't be counted) and when the
 * start began (ms, for the time it has taken). */
export type EngineStep = 'files' | 'unpack' | 'boot' | 'handover';
export const engineStep = signal<{ step: EngineStep; value: number | null; first: boolean }>({ step: 'boot', value: null, first: false });
export const engineSince = signal(0);

const os = proc.platform;
const join = (...p: string[]) => p.join(os === 'windows' ? '\\' : '/');

const answers = async () => {
  try {
    const r = await fetch(`${server()}/api/ops/beta`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    return r.ok && (await r.json()).ok === true;
  } catch {
    return false;
  }
};

const PARTS = [part0, part1, part2, part3, part4, part5, part6, part7, part8, part9, part10, part11];
/** The parts this app carries (none in a build from source, whose parts are empty files). */
async function parts(): Promise<Uint8Array[]> {
  const all: Uint8Array[] = [];
  for (const url of PARTS) {
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
    if (bytes.length) all.push(bytes);
  }
  return all;
}

// Windows: PowerShell with the script as -EncodedCommand (UTF-16LE, base64), so no path needs quoting for cmd or for
// the way arguments reach a Windows program. NSH 0.8.0 starts it with a stripped environment (PATHEXT cut to its last
// entry, no APPDATA or LOCALAPPDATA), so the script first puts back what a new terminal would have: PATHEXT, the
// machine's and the person's PATH, and the folders tools look for.
const ps = (s: string) => `'${s.replace(/'/g, "''")}'`;
const PS_ENV = `$m = [Environment]::GetEnvironmentVariable('PATHEXT', 'Machine'); if ($m) { $env:PATHEXT = $m }
$p = @([Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User'), $env:Path) | Where-Object { $_ }
$env:Path = ($p -join ';')
if (-not $env:APPDATA) { $env:APPDATA = [Environment]::GetFolderPath('ApplicationData') }
if (-not $env:LOCALAPPDATA) { $env:LOCALAPPDATA = [Environment]::GetFolderPath('LocalApplicationData') }
if (-not $env:USERPROFILE) { $env:USERPROFILE = [Environment]::GetFolderPath('UserProfile') }
`;
export function powershell(script: string): [string, string[]] {
  script = PS_ENV + script;
  let bin = '';
  for (let i = 0; i < script.length; i++) {
    const c = script.charCodeAt(i);
    bin += String.fromCharCode(c & 0xff, c >> 8);
  }
  return ['powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', btoa(bin)]];
}

const PIECE = 8 * 1024 * 1024; // the most fs.writeFile takes at once

const nodeIn = (dir: string) => (os === 'windows' ? join(dir, 'node', 'node.exe') : join(dir, 'node', 'bin', 'node'));

/** Unpacks this version's engine into the data directory once; returns its folder. The parts are one .tar.gz cut in
 * slices: each is written in pieces, the pieces joined by the shell (PowerShell on Windows) and the whole unpacked by
 * tar, which every desktop has (macOS, Linux, and Windows 10 and later in System32, named by its path there: Git's
 * GNU tar, often first on PATH, takes C:\… for a remote host). */
async function unpack(total: number): Promise<string> {
  const root = join(proc.dataDir!, 'engine');
  const dir = join(root, `${VERSION}-${total}`);
  if ((await exists(join(dir, '.ready'))) && (await exists(nodeIn(dir)))) return dir;
  engineState.set('unpacking');
  engineStep.set({ step: 'files', value: 0, first: true });
  const all = await parts();
  let written = 0;
  const pieces = join(root, 'pieces');
  await mkdir(pieces, { recursive: true });
  await mkdir(dir, { recursive: true });
  const names: string[] = [];
  for (const bytes of all)
    for (let at = 0; at < bytes.length; at += PIECE) {
      const name = `piece-${String(names.length).padStart(3, '0')}`;
      await writeFile(join(pieces, name), bytes.subarray(at, at + PIECE));
      names.push(name);
      written += Math.min(PIECE, bytes.length - at);
      engineStep.set({ step: 'files', value: written / total, first: true });
    }
  engineStep.set({ step: 'unpack', value: null, first: true });
  const r =
    os === 'windows'
      ? await run(
          ...powershell(`$o = [IO.File]::Create(${ps(join(pieces, 'engine.tar.gz'))})
foreach ($p in @(${names.map((n) => ps(join(pieces, n))).join(', ')})) { $b = [IO.File]::ReadAllBytes($p); $o.Write($b, 0, $b.Length) }
$o.Close()
& (Join-Path ([Environment]::GetFolderPath('System')) 'tar.exe') -xzf ${ps(join(pieces, 'engine.tar.gz'))} -C ${ps(dir)}
if (-not $?) { exit 1 }
exit $LASTEXITCODE`),
          // no cwd: NSH 0.8.0 refused the data directory as a process's cwd on Windows though fs.write grants it; every path here is absolute
          { timeoutMs: 5 * 60_000 },
        )
      : await run(os === 'macos' ? '/bin/zsh' : '/bin/bash', ['-c', 'cat "$1"/piece-* | tar -xzf - -C "$2"', 'sh', pieces, dir], { timeoutMs: 5 * 60_000 });
  for (const n of [...names, 'engine.tar.gz']) await unlink(join(pieces, n)).catch(() => {});
  if (r.code !== 0 || !(await exists(nodeIn(dir)))) throw new Error(`unpacking MOGA: ${r.stderr.trim() || r.stdout.trim() || `exit ${r.code}`}`);
  await writeFile(join(dir, '.ready'), VERSION);
  return dir;
}

/** Deletes the engines other versions unpacked beside `keep` (each about 840 MB unpacked; an update unpacks its own
 * and nothing else removed the one before). Their `.ready` goes first, so a folder left half deleted (a file still
 * open) is unpacked again, never run, if that version comes back. */
async function pruneEngines(keep: string) {
  const root = join(proc.dataDir!, 'engine');
  const names = (await readdir(root).catch(() => [])) as string[];
  for (const name of names) {
    const dir = join(root, name);
    if (dir === keep || name === 'pieces') continue;
    await unlink(join(dir, '.ready')).catch(() => {});
    const r =
      os === 'windows'
        ? await run(...powershell(`Remove-Item -LiteralPath ${ps(dir)} -Recurse -Force`), { timeoutMs: 5 * 60_000 })
        : await run(os === 'macos' ? '/bin/zsh' : '/bin/bash', ['-c', 'rm -rf -- "$1"', 'sh', dir], { timeoutMs: 5 * 60_000 });
    note(r.code === 0 ? 'info' : 'warn', 'studio.engine.pruned', { data: { dir, code: r.code, err: r.stderr.trim().slice(0, 300) } });
  }
}

/** Has the unpacked engine start the home's serve, or find one that came up meanwhile, through the person's login shell;
 * answers whether it was started. `there`: one answers that this app cannot use, and is to hand over first. The starter
 * ends once the serve answers, and the serve goes on without it. */
async function startServe(dir: string, there: boolean): Promise<{ url: string; started: boolean }> {
  const js = join(dir, 'moga', 'dist', 'moga.js');
  const { Outside } = await import('moga-native');
  if (os === 'windows' && !there) {
    const up = await startDirectly(dir, js);
    if (up) return up;
  }
  const args = [js, 'serve', '--background'];
  const said = await (os === 'windows'
    ? Outside.run(nodeIn(dir), args)
    : Outside.run(os === 'macos' ? '/bin/zsh' : '/bin/bash', ['-lc', 'exec "$0" "$@"', nodeIn(dir), ...args]));
  const up = /^MOGA (started|found) → (http:\/\/127\.0\.0\.1:\d+\/k\/[0-9a-f]{32})\//m.exec(said);
  if (!up) throw new Error(said || 'MOGA did not start');
  return { url: up[2]!, started: up[1] === 'started' };
}

/** Starts the serve itself, without the starter in between, which costs about a second on Windows (#2788): there the
 * app needs no shell for the person's PATH. Null when it ended before it answered: another program's serve came first,
 * or it could not start. The starter tells the two apart. */
async function startDirectly(dir: string, js: string): Promise<{ url: string; started: boolean } | null> {
  const { Outside } = await import('moga-native');
  const pid = await Outside.start(nodeIn(dir), serveArgs(js));
  for (const since = Date.now(); await Outside.lives(pid); await new Promise((r) => setTimeout(r, 50))) {
    // only its own file is asked: a dead serve's, left behind when the computer was shut down, would hold each look up
    const info = await written();
    if (info?.pid === pid && (await answering(info))) return { url: info.url, started: true };
    if (Date.now() - since > SERVE_ANSWER_MS) throw new Error('MOGA did not answer within a minute');
  }
  return null;
}

/** The serve's file could not be read when last looked at: said once, not at every look. */
let unread = false;
/** What the serve of this person's MOGA home wrote about itself, or a dead one left behind. The native side says where
 * that home is, by the serve's own rule: a second one here would miss the serve of a `MOGA_HOME` (#2982). */
async function written(): Promise<ServeInfo | null> {
  try {
    const said = await (await import('moga-native')).Outside.written();
    unread = false;
    // no file: no serve runs here
    return said === null ? null : parseServe(said);
  } catch (e) {
    const was = unread;
    unread = true;
    if (!was) note('error', 'studio.engine.unread', { msg: (e as Error).message });
    return null;
  }
}

/** Whether the serve that wrote `info` answers. One that was killed, or went down with the computer, leaves its file, and
 * Windows takes two seconds to say that nothing listens at the address in it (macOS and Linux say so at once): there its
 * process is looked for first. */
async function answering(info: ServeInfo): Promise<boolean> {
  try {
    if (os === 'windows' && !(await (await import('moga-native')).Outside.lives(info.pid))) return false;
    const said = parseServe(await (await fetch(`${info.url}/api/serve`, { signal: AbortSignal.timeout(SERVE_ASK_MS) })).text());
    return !!said && sameServe(said, info);
  } catch {
    // the one that wrote the file is gone, or takes the connection and says nothing
    return false;
  }
}

/** The serve that runs in this person's MOGA home, by the file it wrote and its own answer; `usable`: no older than the
 * app. Null when none answers. */
async function running(): Promise<{ url: string; usable: boolean } | null> {
  const info = await written();
  return info && (await answering(info)) ? { url: info.url, usable: serves(info, VERSION) } : null;
}

let staying = '';
/** Tells the serve at `url` that this app uses it: a stream held open until the app ends, however it ends. When the
 * serve goes first (it died, or a newer MOGA took over), the app finds or starts the next one. */
async function stay(url: string) {
  if (staying === url) return;
  staying = url;
  try {
    const reader = (await fetch(`${url}/api/serve/app`)).body!.getReader();
    while (!(await reader.read()).done);
  } catch {
    // the connection broke: the serve is gone too
  }
  if (staying !== url) return;
  staying = '';
  note('warn', 'studio.engine.lost', { data: { url: withoutKey(url) } });
  await new Promise((r) => setTimeout(r, 500));
  await ensureEngine();
}

/** The app works on the serve at `url` from now on. */
function use(url: string): true {
  server.set(url);
  engineState.set('running');
  void stay(url);
  return true;
}

/** The serve to use, if one runs: one at an address set by hand in Settings (another MOGA's) while it answers, else the
 * one of this computer (`there`). `up`: the app is on it. */
async function find(): Promise<{ up: boolean; there: { url: string; usable: boolean } | null }> {
  const there = await running();
  const byHand = await Storage.getItem('moga.server').catch(() => null);
  if (byHand && byHand !== there?.url && (await answers())) return { up: true, there };
  return { up: !!there?.usable && use(there.url), there };
}

let looking = false;
/** Where the app could start no serve itself (a build from source carries none, or its own failed): one that someone
 * starts beside it is used, whenever it comes and on whatever port. */
async function lookOut() {
  if (looking) return;
  looking = true;
  do await new Promise((r) => setTimeout(r, 2000));
  while (engineState() !== 'running' && (starting || !(await find()).up));
  looking = false;
}

/** On a phone MOGA starts in the app's web view (../in-app.ts): the lock shows it starting until the page says so. */
async function inAppStarted(): Promise<boolean> {
  engineSince.set(Date.now());
  engineStep.set({ step: 'boot', value: null, first: false });
  engineState.set('starting');
  try {
    await engineReady;
    engineState.set('running');
    note('info', 'studio.engine.started', { data: { dir: 'in-app', ms: Date.now() - engineSince() } });
    return true;
  } catch (e) {
    engineProblem.set((e as Error).message);
    engineState.set('failed');
    return false;
  }
}

let starting: Promise<boolean> | null = null;
/** Finds the serve of this computer, or starts the app's own MOGA when there is none and this app carries one. True once
 * MOGA answers (whoever started it). */
export function ensureEngine(): Promise<boolean> {
  return (starting ??= start().finally(() => (starting = null)));
}

async function start(): Promise<boolean> {
  // a test shows the lock in one of these states (`moga.engine` in the app's storage), 24 s in, starting nothing
  const shown = await Storage.getItem('moga.engine').catch(() => null);
  if (shown === 'files' || shown === 'unpacking' || shown === 'starting' || shown === 'failed') {
    engineProblem.set(shown === 'failed' ? 'exit 1' : '');
    engineStep.set(
      shown === 'files'
        ? { step: 'files', value: 0.62, first: true }
        : shown === 'unpacking'
          ? { step: 'unpack', value: null, first: true }
          : { step: 'boot', value: null, first: true },
    );
    engineSince.set(Date.now() - 24_000);
    engineState.set(shown === 'files' ? 'unpacking' : shown);
    return false;
  }
  if (inApp()) return inAppStarted();
  if (WEB) return true;
  // a browser's Studio is the page of the MOGA that serves it
  if (SERVED || platform.os === 'web') return answers();
  const { up, there } = await find();
  if (up) return true;
  try {
    // the lock says MOGA is starting from now: reading the parts takes a moment
    engineSince.set(Date.now());
    engineStep.set({ step: 'boot', value: null, first: false });
    engineState.set('starting');
    // the archive's size names this build's folder; a build from source carries none
    const total = Number(await (await fetch(sizeUrl)).text()) || 0;
    if (!total) {
      engineState.set('idle');
      void lookOut();
      return false;
    }
    const dir = await unpack(total);
    engineStep.set({ step: 'boot', value: null, first: engineStep().first });
    engineState.set('starting');
    if (there) engineStep.set({ step: 'handover', value: null, first: engineStep().first });
    const { url, started } = await startServe(dir, !!there);
    note('info', 'studio.engine.started', { data: { dir, started, ms: Date.now() - engineSince() } });
    // after the start, so deleting never holds it up; a serve found running may run from one of them
    if (started) void pruneEngines(dir).catch((e: Error) => note('warn', 'studio.engine.pruned', { msg: e.message }));
    return use(url);
  } catch (e) {
    engineProblem.set((e as Error).message);
    engineState.set('failed');
    note('error', 'studio.engine.failed', { msg: (e as Error).message });
    void lookOut();
    return false;
  }
}
