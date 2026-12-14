// Chromium (CEF) for the engine's live `<Html>` pages, downloaded the first time a page is drawn (issue #1338). The
// desktop app does not carry it (about 150–430 MB): the CEF build the engine was built against is fetched from CEF's
// own builds (cef-builds.spotifycdn.com), checked against the SHA-1 pinned below, unpacked into the MOGA home
// (<home>/cef/<version>) and used from there by every later run. MOGA_CEF_PATH (or CEF_PATH) names one already on disk.
//
// The layout is what engine/src/outside/cef.rs looks for: on macOS `Chromium Embedded Framework.framework` in the
// folder; elsewhere libcef.so or libcef.dll beside its resources (icudtl.dat, the .pak files, locales/). Linux and
// Windows link libcef, so a moga-gpu built with CEF is started with the folder on its library path (`cefEnv`).
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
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

/** What a moga-gpu built with CEF needs in its environment to find the CEF in `dir`. */
export function cefEnv(dir: string, platform: string = process.platform): Record<string, string> {
  const env: Record<string, string> = { MOGA_CEF_PATH: dir };
  const join = (v: string | undefined) => [dir, ...(v ? [v] : [])].join(platform === 'win32' ? ';' : ':');
  // libcef is linked: the loader finds it on the library path (Linux) or the PATH (Windows); macOS loads it by its path
  if (platform === 'linux') env.LD_LIBRARY_PATH = join(process.env.LD_LIBRARY_PATH);
  if (platform === 'win32') env.PATH = join(process.env.PATH ?? process.env.Path);
  return env;
}

/** How far a download is: bytes so far of the whole. */
export type CefProgress = { done: number; total: number };
/** What the Studio hears of a download (server/http.ts's event stream): how far, done, or why it failed. */
export type CefEvent = CefProgress | { ready: true } | { error: string };
/** `cef`: a CefEvent, each whole percent of a download and at its end. */
export const cefEvents = new EventEmitter();
let fetching: Promise<string> | null = null;
let progress: CefProgress | null = null;

/** The download under way, if one is. */
export const cefProgress = (): CefProgress | null => progress;

/** CEF's folder: the one on disk, or downloaded, checked and unpacked now (once, however many ask at a time). */
export function ensureCef(): Promise<string> {
  const found = cefFound();
  if (found) return Promise.resolve(found);
  return (fetching ??= download()
    .then(
      (dir) => {
        cefEvents.emit('cef', { ready: true } satisfies CefEvent);
        return dir;
      },
      (e: Error) => {
        cefEvents.emit('cef', { error: e.message } satisfies CefEvent);
        throw e;
      },
    )
    .finally(() => {
      fetching = null;
      progress = null;
    }));
}

async function download(): Promise<string> {
  const a = cefArchive();
  if (!a) throw new Error(`no CEF build for ${process.platform}-${process.arch}: <Html> pages are drawn as nothing`);
  const dir = cefDir();
  const work = `${dir}.part`;
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  const archive = path.join(work, a.file);
  progress = { done: 0, total: a.size };
  const r = await fetch(a.url);
  if (!r.ok || !r.body) throw new Error(`CEF download: ${r.status} from ${a.url}`);
  const sha1 = createHash('sha1');
  // read piece by piece (the web version bundles this module, and has no node:stream)
  const reader = r.body.getReader();
  const fd = fs.openSync(archive, 'w');
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      sha1.update(value);
      fs.writeSync(fd, value);
      if (progress) {
        const was = Math.floor((progress.done / progress.total) * 100);
        progress.done += value.length;
        if (Math.floor((progress.done / progress.total) * 100) !== was) cefEvents.emit('cef', { ...progress } satisfies CefEvent);
      }
    }
  } finally {
    fs.closeSync(fd);
  }
  const got = sha1.digest('hex');
  if (got !== a.sha1) {
    fs.rmSync(work, { recursive: true, force: true });
    throw new Error(`CEF download: SHA-1 ${got}, not ${a.sha1}`);
  }
  // tar reads .bz2 on macOS, Linux and Windows 10 on (bsdtar)
  const unpacked = path.join(work, 'x');
  fs.mkdirSync(unpacked);
  await new Promise<void>((resolve, reject) => {
    const t = spawn('tar', ['-xjf', archive, '-C', unpacked], { stdio: 'ignore' });
    t.on('error', reject);
    t.on('exit', (code) => (code ? reject(new Error(`CEF download: tar ended with ${code}`)) : resolve()));
  });
  fs.rmSync(archive);
  const top = path.join(unpacked, fs.readdirSync(unpacked).find((n) => n.startsWith('cef_binary_')) ?? '');
  const out = path.join(work, 'cef');
  fs.mkdirSync(out);
  // Release (the library, or the framework on macOS) and Resources (paks, icudtl.dat, locales) into one folder
  for (const part of ['Release', 'Resources']) {
    const from = path.join(top, part);
    if (!fs.existsSync(from)) continue;
    for (const n of fs.readdirSync(from)) fs.renameSync(path.join(from, n), path.join(out, n));
  }
  const lib =
    process.platform === 'darwin'
      ? path.join('Chromium Embedded Framework.framework', 'Chromium Embedded Framework')
      : process.platform === 'win32'
        ? 'libcef.dll'
        : 'libcef.so';
  if (!fs.existsSync(path.join(out, lib))) throw new Error(`CEF download: no ${lib} in ${a.file}`);
  fs.writeFileSync(path.join(out, DONE), `${CEF_VERSION}\n`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.renameSync(out, dir);
  fs.rmSync(work, { recursive: true, force: true });
  return dir;
}
