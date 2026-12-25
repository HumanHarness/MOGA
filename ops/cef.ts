// Chromium (CEF) for the engine's live `<Html>` pages, downloaded the first time a page is drawn (issue #1338). The
// desktop app does not carry it (about 150–430 MB): the CEF build the engine was built against is fetched from CEF's
// own builds (cef-builds.spotifycdn.com), checked against the SHA-1 pinned below, unpacked into the MOGA home
// (<home>/cef/<version>) and used from there by every later run. MOGA_CEF_PATH (or CEF_PATH) names one already on disk.
//
// The layout is what engine/src/outside/cef.rs looks for: on macOS `Chromium Embedded Framework.framework` in the
// folder; elsewhere libcef.so or libcef.dll beside its resources (icudtl.dat, the .pak files, locales/). Linux and
// Windows link libcef, so a moga-gpu built with CEF is started with the folder on its library path (`cefEnv`).
//
// Getting it is one Effect program (decision 0011) whose state is told as it changes (`cefState`, `cefEvents`):
//   missing → downloading (ops/download.ts: progress, retries, resume, SHA-1) → unpacking → ready
// and from any of those to failed or cancelled. ready, failed and cancelled end a try; the next ask after failed or
// cancelled starts another, which continues the download where it stopped. Unpacking (tar) has a time limit, and the
// tar process and the half-made folder are removed however the try ends.
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { Cause, Data, Duration, Effect, Exit } from 'effect';
import { download, type Download } from './download.ts';
import { home } from './projects.ts';

/** The CEF the engine is built against: keep it the version of `cef-dll-sys` in engine/Cargo.lock (158.1.1+158.0.7). */
export const CEF_VERSION = '158.0.7+g8900448+chromium-158.0.8127.108';

/** CEF's minimal build per platform: its name in CEF's builds, SHA-1 (CEF's own .sha1 beside each) and size in bytes. */
export const CEF_BUILDS: Record<string, { name: string; sha1: string; size: number }> = {
  'darwin-arm64': { name: 'macosarm64', sha1: '065a3f6ef3b792f634a000043e66904435a40b9f', size: 140860980 },
  'darwin-x64': { name: 'macosx64', sha1: '7bbdda4e68b311ad5b62aa163b64e3afbfd870c1', size: 149281486 },
  'linux-x64': { name: 'linux64', sha1: '8254a68ce46a6eff19c76ad964dcab5f5d50b02d', size: 339832832 },
  'linux-arm64': { name: 'linuxarm64', sha1: '3631929f252895b585ed044fa4c3ee26d1d6727d', size: 435642106 },
  'win32-x64': { name: 'windows64', sha1: '2b5634cb982bdac9463a161e009240fcb2601726', size: 181219954 },
  'win32-arm64': { name: 'windowsarm64', sha1: '070e9ff0131b1e973848aebaccf9711ce5491b08', size: 174242410 },
};

/** Where CEF's builds are fetched: MOGA_CEF_MIRROR names a copy of the same files (an office that blocks the CDN). */
const cdn = () => (process.env.MOGA_CEF_MIRROR || 'https://cef-builds.spotifycdn.com').replace(/\/+$/, '');

/** The archive to download for a platform, or undefined where CEF has none. */
export function cefArchive(platform: string = process.platform, arch: string = process.arch) {
  const b = CEF_BUILDS[`${platform}-${arch}`];
  if (!b) return undefined;
  const file = `cef_binary_${CEF_VERSION}_${b.name}_minimal.tar.bz2`;
  return { ...b, file, url: `${cdn()}/${encodeURIComponent(file)}` };
}

/** Where the downloaded CEF lives: one folder per version, so an engine built against a newer one fetches its own. */
export const cefDir = () => path.join(home(), 'cef', CEF_VERSION);
const DONE = '.complete';

/** A CEF already on disk: MOGA_CEF_PATH, CEF_PATH, or one downloaded before. */
export function cefFound(): string | undefined {
  const named = process.env.MOGA_CEF_PATH || process.env.CEF_PATH;
  if (named) return named;
  const dir = cefDir();
  return fs.existsSync(path.join(dir, DONE)) ? dir : undefined;
}

/** Whether CEF comes by download, the first time a page is drawn: the desktop app's MOGA (cli/run.ts, where the one it
 * carries is missing) and npm's. A build from source finds the CEF it was built with. */
export const downloadsCef = () => process.env.MOGA_DESKTOP === '1' || process.env.MOGA_NPM === '1';

/** What a moga-gpu built with CEF needs in its environment to find the CEF in `dir`. */
export function cefEnv(dir: string, platform: string = process.platform): Record<string, string> {
  const env: Record<string, string> = { MOGA_CEF_PATH: dir };
  const join = (v: string | undefined) => [dir, ...(v ? [v] : [])].join(platform === 'win32' ? ';' : ':');
  // libcef is linked: the loader finds it on the library path (Linux) or the PATH (Windows); macOS loads it by its path
  if (platform === 'linux') env.LD_LIBRARY_PATH = join(process.env.LD_LIBRARY_PATH);
  if (platform === 'win32') env.PATH = join(process.env.PATH ?? process.env.Path);
  return env;
}

/** Where getting CEF is. `ready`, `failed` and `cancelled` end a try. */
export type CefState =
  | { state: 'missing' }
  | { state: 'downloading'; download: Download }
  | { state: 'unpacking' }
  | { state: 'ready'; dir: string }
  | { state: 'failed'; error: string }
  | { state: 'cancelled' };

/** Every change of `cefState()`, as `cef` events. */
export const cefEvents = new EventEmitter();
cefEvents.setMaxListeners(0);

let state: CefState = { state: 'missing' };
const set = (s: CefState) => {
  state = s;
  cefEvents.emit('cef', s);
};

/** Where getting CEF is now: ready when one is on disk. */
export function cefState(): CefState {
  const found = cefFound();
  if (found && state.state !== 'ready') return { state: 'ready', dir: found };
  return state;
}

/** How long unpacking may take (tests make it short). */
export const cefTuning = { unpackMs: 10 * 60_000 };

class CefError extends Data.TaggedError('CefError')<{ message: string }> {}

let running: { done: Promise<string>; abort: AbortController } | null = null;

/** CEF's folder: the one on disk, or downloaded, checked and unpacked now (once, however many ask at a time). */
export function ensureCef(): Promise<string> {
  const found = cefFound();
  if (found) return Promise.resolve(found);
  if (running) return running.done;
  const abort = new AbortController();
  const done = Effect.runPromise(
    getCef.pipe(
      Effect.onExit((exit) =>
        Effect.sync(() => {
          if (Exit.isSuccess(exit)) set({ state: 'ready', dir: exit.value });
          else if (Cause.hasInterruptsOnly(exit.cause) || abort.signal.aborted) set({ state: 'cancelled' });
          else set({ state: 'failed', error: errorOf(exit.cause) });
        }),
      ),
    ),
    { signal: abort.signal },
  ).finally(() => {
    running = null;
  });
  running = { done, abort };
  return done;
}

/** Stops getting CEF: the try ends cancelled, and what it had made is removed (the download's part stays, to resume). */
export function cancelCef() {
  running?.abort.abort();
}

const errorOf = (cause: Cause.Cause<unknown>): string => {
  const e = Cause.squash(cause);
  return e instanceof Error || (e && typeof e === 'object' && 'message' in e) ? String((e as Error).message) : String(e);
};

/** The library a CEF folder holds for a platform: what tells a whole one. */
export const cefLib = (platform: string = process.platform) =>
  platform === 'darwin' ? path.join('Chromium Embedded Framework.framework', 'Chromium Embedded Framework') : platform === 'win32' ? 'libcef.dll' : 'libcef.so';

/** A folder for the try, removed however it ends. */
const workDir = (work: string) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      fs.rmSync(work, { recursive: true, force: true });
      fs.mkdirSync(work, { recursive: true });
      return work;
    }),
    () => Effect.sync(() => fs.rmSync(work, { recursive: true, force: true })),
  );

/** Windows' own tar (bsdtar, in System32), which reads .bz2 and drive letters: Git's GNU tar, often first on PATH,
 * takes D:\… for a remote host. */
const tarCommand = () => (process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar');

/** tar unpacks the archive (it reads .bz2 on macOS, Linux and Windows 10 on): within cefTuning.unpackMs, and the
 * process is ended if the try is stopped or runs out of time. */
const untar = (archive: string, into: string) =>
  Effect.acquireRelease(
    Effect.sync(() => spawn(tarCommand(), ['-xjf', archive, '-C', into], { stdio: 'ignore' })),
    (t) => Effect.sync(() => void (t.exitCode === null && t.signalCode === null && t.kill())),
  ).pipe(
    Effect.flatMap((t) =>
      Effect.callback<void, CefError>((resume) => {
        t.once('error', (e) => resume(Effect.fail(new CefError({ message: `CEF unpack: ${e.message}` }))));
        t.once('exit', (code) => resume(code ? Effect.fail(new CefError({ message: `CEF unpack: tar ended with ${code}` })) : Effect.void));
      }),
    ),
    Effect.timeoutOrElse({
      duration: Duration.millis(cefTuning.unpackMs),
      orElse: () => Effect.fail(new CefError({ message: `CEF unpack: tar took more than ${Math.round(cefTuning.unpackMs / 1000)} s` })),
    }),
    Effect.scoped,
  );

const getCef = Effect.gen(function* () {
  const a = cefArchive();
  if (!a) return yield* new CefError({ message: `no CEF build for ${process.platform}-${process.arch}: <Html> pages are drawn as nothing` });
  const dir = cefDir();
  const work = yield* workDir(`${dir}.part`);
  const archive = path.join(work, a.file);
  yield* Effect.tryPromise({
    try: (signal) =>
      download(a.url, {
        label: 'Chromium',
        // the part is kept between tries by the build's SHA-1: a newer CEF never continues an older one's
        key: `cef-${a.sha1}`,
        size: a.size,
        sha1: a.sha1,
        to: archive,
        signal,
        onProgress: (d) => {
          if (d.status === 'downloading' || d.status === 'retrying' || d.status === 'checking') set({ state: 'downloading', download: d });
        },
      }),
    catch: (e) => new CefError({ message: `CEF download: ${(e as Error).message}` }),
  });
  set({ state: 'unpacking' });
  const out = yield* runtime(archive, work, process.platform);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.renameSync(out, dir);
  return dir;
}).pipe(Effect.scoped);

/** What a page needs of a CEF build, from its archive: Release (the library, or the framework on macOS) and Resources
 * (paks, icudtl.dat, locales) unpacked into `<work>/cef`, checked to hold the library and marked whole. */
const runtime = (archive: string, work: string, platform: string) =>
  Effect.gen(function* () {
    const unpacked = path.join(work, 'x');
    fs.mkdirSync(unpacked);
    yield* untar(archive, unpacked);
    fs.rmSync(archive);
    const top = path.join(unpacked, fs.readdirSync(unpacked).find((n) => n.startsWith('cef_binary_')) ?? '');
    const out = path.join(work, 'cef');
    fs.mkdirSync(out);
    for (const part of ['Release', 'Resources']) {
      const from = path.join(top, part);
      if (!fs.existsSync(from)) continue;
      for (const n of fs.readdirSync(from)) fs.renameSync(path.join(from, n), path.join(out, n));
    }
    fs.rmSync(unpacked, { recursive: true, force: true });
    const lib = cefLib(platform);
    if (!fs.existsSync(path.join(out, lib))) return yield* new CefError({ message: `CEF unpack: no ${lib} in ${path.basename(archive)}` });
    fs.writeFileSync(path.join(out, DONE), `${CEF_VERSION}\n`);
    return out;
  });

/** CEF's runtime for another platform into `into` (scripts/engine-build.ts: the desktop app carries it): the pinned
 * build downloaded (ops/download.ts, checked against its SHA-1), unpacked and laid out as `ensureCef` lays it out. */
export function cefRuntime(platform: string, arch: string, into: string): Promise<string> {
  const a = cefArchive(platform, arch);
  if (!a) return Promise.reject(new Error(`no CEF build for ${platform}-${arch}`));
  return Effect.runPromise(
    Effect.gen(function* () {
      const work = yield* workDir(`${into}.part`);
      const archive = path.join(work, a.file);
      yield* Effect.tryPromise({
        try: (signal) => download(a.url, { label: 'Chromium', key: `cef-${a.sha1}`, size: a.size, sha1: a.sha1, to: archive, signal }),
        catch: (e) => new CefError({ message: `CEF download: ${(e as Error).message}` }),
      });
      const out = yield* runtime(archive, work, platform);
      fs.rmSync(into, { recursive: true, force: true });
      fs.renameSync(out, into);
      return into;
    }).pipe(Effect.scoped),
  );
}
