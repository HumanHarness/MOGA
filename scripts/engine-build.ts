// The MOGA the desktop app carries (studio/features/engine.ts): Node, MOGA's bundled CLI with its npm packages, and
// ffmpeg and ffprobe, packed as studio/engine/engine-<n>.tar.zst for one OS and architecture. `studio-release.ts package`
// runs it before each `nsh package` and empties the parts again after, so a build from source carries none.
//
//   node scripts/engine-build.ts [--os macos|windows|linux] [--arch arm64|x86_64] [--sign <Developer ID>] [--no-npm]
//
// Node is pinned to an official LTS release below (signed on macOS and Windows), ffmpeg and
// ffprobe are ffmpeg-static's builds, and on Linux ours, under the LGPL and with hardware decoding and encoding
// (scripts/linux-ffmpeg.sh), whose libraries moga-gpu also decodes with in process. Claude Code's own binary (an optional package of the Agent SDK, 400 MB) is left
// out: the app's MOGA uses the `claude` the person installed, as the Claude Code engine needs it anyway.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { constants, createZstdDecompress, gunzipSync, zstdCompress } from 'node:zlib';
import { bundlePrograms } from './bundle.ts';
import { cefLib, cefRuntime } from '../ops/cef.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
/** The parts the app carries, slices of one .tar.zst in order (an empty file is a part not used); engine.ts imports each by name. */
export const PARTS = 12;
const PART_SIZE = 60 * 1024 * 1024;
const partPath = (i: number) => path.join(ROOT, 'studio', 'engine', `engine-${i}.tar.zst`);
/** The archive's size in bytes (empty when the app carries none): the app names the unpacked folder by it without reading the parts. */
const sizePath = path.join(ROOT, 'studio', 'engine', 'engine-size.txt');
const FFMPEG_STATIC = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1';

// https://nodejs.org/en/blog/release/v26.15.1 (Lithium LTS)
// Update the version and its https://nodejs.org/dist/v26.15.1/SHASUMS256.txt entries together.
const NODE_VERSION = 'v26.15.1';
const NODE_SHA256 = {
  darwin: {
    arm64: '61736b6519adcc3142aba5a7cffe0763cd750f96b58a27ea4c95f109d9fe6515',
    x64: 'e03baed9ebdf74d98987bff133984d3546458ace517fe6669c6e995ff0c61a32',
  },
  linux: { arm64: '445cbe20f8dd106dabd470c81bcb0f7758684dac81dc2b68dffcb8af6de927b5', x64: '1866b4e5a0116e006cdffd40c32980429760613406df18fa5e8900efd0a662cd' },
  win32: { arm64: '41319cc1ed09ff2ec785fcc23343867d03e9479c5ebed3546a7fa50fb220729a', x64: 'd2547f11d5f9b9d227c73ae32ce7c47ea9acfdf1fe77421268909c5e0c37de1e' },
};

export function nodeTarget(os: string, arch: string) {
  const plat = os === 'macos' ? 'darwin' : os === 'windows' ? 'win32' : os === 'linux' ? 'linux' : undefined;
  const a = arch === 'arm64' || arch === 'aarch64' ? 'arm64' : arch === 'x64' || arch === 'x86_64' ? 'x64' : undefined;
  if (!plat || !a) throw new Error(`no engine for ${os}-${arch}`);
  const name = `node-${NODE_VERSION}-${plat === 'win32' ? 'win' : plat}-${a}`;
  const archive = `${name}.${plat === 'win32' ? 'zip' : 'tar.gz'}`;
  return { plat, arch: a, name, archive, url: `https://nodejs.org/dist/${NODE_VERSION}/${archive}`, sha256: NODE_SHA256[plat][a] };
}

const argv = process.argv.slice(2);
const flag = (k: string) => {
  const i = argv.indexOf(`--${k}`);
  return i < 0 ? undefined : argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : 'true';
};
/** Windows' own tar (bsdtar, in System32): Git's GNU tar, often first on PATH, takes D:\… for a remote host. */
const TAR = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
const run = (cmd: string, args: string[], cwd = ROOT, env?: Record<string, string>) =>
  execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...env } });

/** FFmpeg as the Linux app carries it: its folder, built the first time (about 7 minutes on 4 cores), and what a cargo
 * build needs to link its libraries. */
export function linuxFfmpeg(): { dir: string; env: Record<string, string> } {
  if (process.platform !== 'linux') throw new Error("the Linux app's FFmpeg is built on Linux (scripts/linux-ffmpeg.sh)");
  const dir = execFileSync(path.join(ROOT, 'scripts', 'linux-ffmpeg.sh'), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
  const found = [path.join(dir, 'libs', 'lib', 'pkgconfig'), process.env.PKG_CONFIG_PATH].filter(Boolean).join(':');
  return { dir, env: { PKG_CONFIG_PATH: found } };
}

/** What the engine's CLI keeps as installed packages; everything else is bundled (scripts/bundle.ts). */
// three and mediabunny the stage server also serves as files, to the preview's engine worker (ops/stage-server.ts)
// pngjs: also in the bundle; the PNG worker thread loads it from where it is installed (ops/png-work.ts)
// onnxruntime-web: its Node build loads its WASM runtime from beside itself (ops/speech/runtime.ts)
const KEEP = [
  '@anthropic-ai/claude-agent-sdk',
  'esbuild',
  '@fontsource/',
  'three',
  'mediabunny',
  '@jsquash/',
  'hash-wasm',
  'pngjs',
  'utif2',
  'onnxruntime-web',
];

/** What Node runs of onnxruntime-web's dist/, 141 MB of builds for every browser backend: ort.node.min.mjs, which loads
 * only the threaded SIMD WASM runtime (15 MB). */
export const NODE_ORT = ['ort.node.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'];

async function download(url: string): Promise<Buffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/** Installs only the Node executable from the verified target archive into the desktop layout. */
export async function installNode(out: string, target: ReturnType<typeof nodeTarget>) {
  const bytes = await download(target.url);
  if (createHash('sha256').update(bytes).digest('hex') !== target.sha256) throw new Error(`SHA-256 mismatch for ${target.url}`);
  const node = path.join(out, 'node');
  fs.mkdirSync(node, { recursive: true });
  fs.writeFileSync(path.join(out, target.archive), bytes);
  const executable = target.plat === 'win32' ? 'node.exe' : 'bin/node';
  run(TAR, ['-xf', target.archive, '-C', 'node', '--strip-components=1', `${target.name}/${executable}`], out);
  fs.rmSync(path.join(out, target.archive));
}

/** Puts libatomic beside the Linux Node: Node needs it, and a fresh Ubuntu or Fedora has none, so the
 * engine could not start there. Needs patchelf and Debian's or Ubuntu's libatomic1. */
function carryLibatomic(out: string) {
  const lib = execFileSync('gcc', ['-print-file-name=libatomic.so.1'], { encoding: 'utf8' }).trim();
  if (!path.isAbsolute(lib)) throw new Error('libatomic.so.1 is missing: install libatomic1');
  fs.mkdirSync(path.join(out, 'node', 'lib'), { recursive: true });
  fs.copyFileSync(lib, path.join(out, 'node', 'lib', 'libatomic.so.1'));
  fs.copyFileSync('/usr/share/doc/libatomic1/copyright', path.join(out, 'licenses', 'libatomic'));
  run('patchelf', ['--set-rpath', '$ORIGIN/../lib', path.join(out, 'node', 'bin', 'node')]);
}

/** Builds the archive for `os`/`arch` (nsh's names) and returns its size in bytes. */
export async function buildEngine(os: string, arch: string, o: { sign?: string; npm?: boolean } = {}): Promise<number> {
  const target = nodeTarget(os, arch);
  const { plat, arch: a } = target;
  const out = path.join(ROOT, 'out', 'engine', `${os}-${a}`);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'bin'), { recursive: true });

  // MOGA: the npm package (dist/moga.js and the files it reads), its CLI bundled again with its packages inside: on
  // Windows, Defender scans each new file Node opens (~50 ms each, one after another), and the npm package's 660
  // module files made the first boot take 15-45 s; bundled, a start reads a few and the rest are read when used
  // (scripts/bundle.ts). Left beside it, installed: what runs or reads its own package folder (Playwright and its
  // browser installer, the Agent SDK's cli.js, esbuild's binary) and the fonts the stage serves as files.
  if (o.npm !== false || !fs.existsSync(path.join(ROOT, 'out', 'npm'))) run('pnpm', ['npm:package']);
  const moga = path.join(out, 'moga');
  fs.cpSync(path.join(ROOT, 'out', 'npm'), moga, { recursive: true });
  await bundlePrograms(path.join(moga, 'dist'), 'app');
  const pkg = JSON.parse(fs.readFileSync(path.join(moga, 'package.json'), 'utf8')) as {
    dependencies: Record<string, string>;
    optionalDependencies?: object;
    bundleDependencies?: string[];
  };
  pkg.dependencies = Object.fromEntries(Object.entries(pkg.dependencies).filter(([n]) => KEEP.some((k) => n === k || n.startsWith(k))));
  delete pkg.optionalDependencies; // the engine is in the archive's bin/
  // what the npm package carries inside is installed here like the rest
  delete pkg.bundleDependencies;
  fs.rmSync(path.join(moga, 'node_modules'), { recursive: true, force: true });
  fs.writeFileSync(path.join(moga, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  // the Agent SDK's peers (its API client, the MCP SDK, zod) are types only to it: sdk.mjs carries what it runs
  run('npm', ['install', '--omit=dev', '--omit=optional', '--legacy-peer-deps', '--no-audit', '--no-fund', '--no-package-lock', '--ignore-scripts'], moga);
  // esbuild's binary is an optional package per OS and arch (left out above with the Agent SDK's 400 MB one): the target's
  const esbuild = JSON.parse(fs.readFileSync(path.join(moga, 'node_modules', 'esbuild', 'package.json'), 'utf8')) as { version: string };
  const bin = path.join(moga, 'node_modules', '@esbuild', `${plat}-${a}`);
  fs.mkdirSync(bin, { recursive: true });
  const tgz = path.join(out, 'esbuild.tgz');
  fs.writeFileSync(tgz, await download(`https://registry.npmjs.org/@esbuild/${plat}-${a}/-/${plat}-${a}-${esbuild.version}.tgz`));
  run(TAR, ['-xzf', tgz, '-C', bin, '--strip-components=1']);
  fs.rmSync(tgz);
  // fontsource ships woff beside woff2; Chromium reads woff2
  const fonts = path.join(moga, 'node_modules', '@fontsource');
  for (const f of fs.readdirSync(fonts, { recursive: true }) as string[]) if (f.endsWith('.woff')) fs.rmSync(path.join(fonts, f));
  const ort = path.join(moga, 'node_modules', 'onnxruntime-web', 'dist');
  for (const f of fs.readdirSync(ort)) if (!NODE_ORT.includes(f)) fs.rmSync(path.join(ort, f), { recursive: true });

  await installNode(out, target);

  // ffmpeg and ffprobe
  const licenses = path.join(out, 'licenses');
  fs.mkdirSync(licenses);
  if (os === 'linux') {
    const { dir } = linuxFfmpeg();
    if (a !== nodeTarget('linux', process.arch).arch) throw new Error(`the Linux app for ${a} is built on ${a}`);
    for (const tool of ['ffmpeg', 'ffprobe']) fs.copyFileSync(path.join(dir, 'bin', tool), path.join(out, 'bin', tool));
    fs.cpSync(path.join(dir, 'licenses'), path.join(licenses, 'ffmpeg'), { recursive: true });
    carryLibatomic(out);
  } else
    for (const tool of ['ffmpeg', 'ffprobe']) {
      const bytes = gunzipSync(await download(`${FFMPEG_STATIC}/${tool}-${plat}-${a}.gz`));
      const dest = path.join(out, 'bin', plat === 'win32' ? `${tool}.exe` : tool);
      fs.writeFileSync(dest, bytes, { mode: 0o755 });
      if (os === 'macos' && o.sign) run('codesign', ['--force', '--options', 'runtime', '--timestamp', '--sign', o.sign, dest]);
    }

  // moga-gpu, MOGA's own engine (engine/, issue #1341): it draws TSX compositions (ops/engine-draw.ts). Built with CEF
  // it also draws live <Html> pages. macOS loads CEF by its path, so one build does both; Linux and Windows link
  // libcef, and a build with CEF cannot start without it, so the app carries a build without (moga-gpu) and one with
  // (moga-gpu-cef).
  buildGpu(os, a, path.join(out, 'bin'), o.sign);
  // moga-denoise, a <Denoise>'s speech models (engine/denoise, ops/denoise.ts): a program of its own, so moga-gpu is
  // built twice without their runtime; DeepFilterNet3's files are fetched when it is first used, not carried
  buildDenoise(os, a, path.join(out, 'bin'), o.sign);
  // and CEF itself, the build the engine was built against (issue #1338: carried, so a page never waits on a download
  // that a network can stop; it changes only with the engine, which comes with the app anyway)
  await carryCef(plat, a, path.join(out, 'cef'), o.sign);

  // one .tar.zst, cut in parts: the app reads an asset in one piece of at most 64 MiB, and unpacks as it reads them
  const bytes = await packed(out, ['node', 'moga', 'bin', 'cef', 'licenses']);
  await checkText(bytes, plat, a);
  const n = Math.ceil(bytes.length / PART_SIZE);
  if (n > PARTS) throw new Error(`the engine needs ${n} parts; the app has room for ${PARTS} (studio/features/engine.ts)`);
  clearEngine();
  for (let i = 0; i < n; i++) fs.writeFileSync(partPath(i), bytes.subarray(i * PART_SIZE, (i + 1) * PART_SIZE));
  fs.writeFileSync(sizePath, String(bytes.length));
  console.log(`engine ${os}-${a}: ${(bytes.length / 1e6).toFixed(1)} MB in ${n} parts → studio/engine/`);
  return bytes.length;
}

const ended = (tar: ChildProcess) =>
  new Promise<void>((done, fail) => {
    tar.once('error', fail);
    tar.once('close', (code) => (code === 0 ? done() : fail(new Error(`tar ended with ${code}`))));
  });

/** `names` in `dir` as a tar compressed with Zstandard, in frames of their own made side by side: at its slowest level,
 * which unpacks as fast as its quickest (a third to a fifth of gzip's time, and a fifth smaller). */
export async function packed(dir: string, names: string[], frame = 32 * 1024 * 1024): Promise<Buffer> {
  const compress = promisify(zstdCompress);
  const params = { [constants.ZSTD_c_compressionLevel]: 19, [constants.ZSTD_c_checksumFlag]: 1 };
  // macOS: no `._` file beside each that has extended attributes, which would break CEF's signature
  const env = { ...process.env, COPYFILE_DISABLE: '1' };
  // bsdtar (macOS, Windows) stores a file with holes as its data and a map, which the app cannot read, in any format but
  // GNU's, where it stores it whole
  const whole = execFileSync(TAR, ['--version'], { encoding: 'utf8' }).includes('bsdtar') ? ['--format', 'gnutar'] : [];
  const tar = spawn(TAR, ['-cf', '-', ...whole, '-C', dir, ...names], { stdio: ['ignore', 'pipe', 'inherit'], env });
  const frames: Promise<Buffer>[] = [];
  let held: Buffer[] = [];
  let size = 0;
  const cut = async (bytes: Buffer) => {
    frames.push(compress(bytes, { params }));
    // no more in memory than are being compressed (Node's threads: 4)
    if (frames.length >= 4) await frames.at(-4);
  };
  const read = async () => {
    for await (const some of tar.stdout as AsyncIterable<Buffer>) {
      held.push(some);
      size += some.length;
      if (size < frame) continue;
      const bytes = Buffer.concat(held);
      size = bytes.length % frame;
      held = [bytes.subarray(bytes.length - size)];
      for (let at = 0; at + frame <= bytes.length; at += frame) await cut(bytes.subarray(at, at + frame));
    }
    if (size) await cut(Buffer.concat(held));
  };
  await Promise.all([read(), ended(tar)]);
  return Buffer.concat(await Promise.all(frames));
}

/** Unpacks what `packed` gave into `dir`. */
export async function unpacked(archive: Buffer, dir: string) {
  const tar = spawn(TAR, ['-xf', '-', '-C', dir], { stdio: ['pipe', 'inherit', 'inherit'] });
  const given = pipeline([archive], createZstdDecompress(), tar.stdin).catch((e: NodeJS.ErrnoException) => {
    // tar is done at the archive's end and may close its input before the rest is taken: how it ended says if it unpacked
    if (e.code !== 'EPIPE' && e.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw e;
  });
  await Promise.all([given, ended(tar)]);
}

export const TEXT_FILM = `export default (
  <Composition id="film" width={640} height={180} fps={30} duration={0.2} background="#000000">
    <Text id="latin" x={160} y={90} size={60} color="#ffffff" text="MOGA" />
    <Text id="chinese" x={480} y={90} size={60} color="#ffffff" text="字幕" />
  </Composition>
);
`;

/** Exports a video of text with the MOGA in `archive`, unpacked away from this checkout, and
 * reads its picture back. Here everything the engine looks for is also above it, so what a package lacks shows only
 * outside: 0.3.0 on Windows exported every film without its text (#2724). Runs on the kind of computer it is for. */
export async function checkText(archive: Buffer, plat: string, arch: string) {
  if (plat !== process.platform || arch !== process.arch) {
    console.warn(`not checked: that ${plat}-${arch} exports text. Export one with it on such a computer before publishing`);
    return;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-engine-'));
  try {
    await unpacked(archive, dir);
    const project = path.join(dir, 'project');
    fs.mkdirSync(path.join(project, 'compositions'), { recursive: true });
    fs.writeFileSync(path.join(project, 'moga.json'), JSON.stringify({ name: 'text', lang: 'en' }));
    fs.writeFileSync(path.join(project, 'compositions', 'film.tsx'), TEXT_FILM);
    // nothing of this computer's own MOGA
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('MOGA_')));
    const exe = plat === 'win32' ? '.exe' : '';
    const node = path.join(dir, 'node', plat === 'win32' ? 'node.exe' : 'bin/node');
    const video = path.join(project, 'text.mp4');
    const args = [path.join(dir, 'moga', 'dist', 'moga.js'), 'render', 'film', '--project', project, '--out', video];
    execFileSync(node, args, { cwd: project, stdio: 'inherit', env: { ...env, MOGA_HOME: path.join(dir, 'home') } });
    const read = ['-v', 'error', '-i', video, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'];
    const missing = blankHalves(execFileSync(path.join(dir, 'bin', `ffmpeg${exe}`), read), 640);
    if (missing.length) throw new Error(`the packed MOGA exported a video without its ${missing.join(' and ')} text`);
    console.log('checked: the packed MOGA exports text');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

/** Which of the two texts, side by side in a grey picture `width` wide, are not there. */
export function blankHalves(grey: Uint8Array, width: number): string[] {
  if (!grey.length) throw new Error('the video has no picture');
  const lit = [false, false];
  grey.forEach((v, i) => (lit[i % width < width / 2 ? 0 : 1] ||= v > 200));
  return ['Latin', 'Chinese'].filter((_, k) => !lit[k]);
}

/** Rust's name for the target, when it is not this machine's. */
function rustTarget(os: string, arch: string): string | undefined {
  const host = process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : process.platform;
  const hostArch = process.arch === 'arm64' ? 'arm64' : 'x64';
  if (os === host && arch === hostArch) return undefined;
  const cpu = arch === 'arm64' ? 'aarch64' : 'x86_64';
  return os === 'macos' ? `${cpu}-apple-darwin` : os === 'windows' ? `${cpu}-pc-windows-msvc` : `${cpu}-unknown-linux-gnu`;
}

/** moga-gpu for `os`/`arch` into `bin`: with CEF on macOS; without, and with as moga-gpu-cef, elsewhere. Building with
 * CEF needs CEF on disk (CEF_PATH, engine/README.md). */
export function buildGpu(os: string, arch: string, bin: string, sign?: string) {
  const exe = os === 'windows' ? '.exe' : '';
  const triple = rustTarget(os, arch);
  const built = path.join(ROOT, 'engine', 'target', ...(triple ? [triple] : []), 'release', `moga-gpu${exe}`);
  // the pinned toolchain (rust-toolchain.toml) carries wasm32 only: another target's std is added for it
  if (triple) run('rustup', ['target', 'add', triple], path.join(ROOT, 'engine'));
  // on Linux the FFmpeg the app carries, linked in: video decoded in this process, by the GPU where it can
  const ffmpeg = os === 'linux' ? linuxFfmpeg().env : undefined;
  const build = (cef: boolean, as: string) => {
    const args = ['build', '--release', '--bin', 'moga-gpu', '--manifest-path', path.join(ROOT, 'engine', 'Cargo.toml')];
    if (triple) args.push('--target', triple);
    const features = [...(cef ? ['cef'] : []), ...(ffmpeg ? ['libav-static'] : [])];
    if (features.length) args.push('--features', features.join(','));
    run('cargo', args, ROOT, ffmpeg);
    const dest = path.join(bin, `${as}${exe}`);
    fs.copyFileSync(built, dest);
    fs.chmodSync(dest, 0o755);
    // with CEF, V8 needs to write and run code under the hardened runtime: without these entitlements a notarized
    // moga-gpu's page renderers crash at start (every page "did not load: ERR_ABORTED")
    const entitlements = cef ? ['--entitlements', path.join(ROOT, 'engine', 'moga-gpu.entitlements')] : [];
    if (os === 'macos' && sign) run('codesign', ['--force', '--options', 'runtime', ...entitlements, '--timestamp', '--sign', sign, dest]);
  };
  if (os === 'macos') build(true, 'moga-gpu');
  else {
    build(false, 'moga-gpu');
    build(true, 'moga-gpu-cef');
  }
}

/** moga-denoise for `os`/`arch` into `bin`. */
export function buildDenoise(os: string, arch: string, bin: string, sign?: string) {
  const exe = os === 'windows' ? '.exe' : '';
  const triple = rustTarget(os, arch);
  if (triple) run('rustup', ['target', 'add', triple], path.join(ROOT, 'engine'));
  const args = ['build', '--release', '-p', 'moga-denoise', '--manifest-path', path.join(ROOT, 'engine', 'Cargo.toml')];
  run('cargo', triple ? [...args, '--target', triple] : args);
  const dest = path.join(bin, `moga-denoise${exe}`);
  fs.copyFileSync(path.join(ROOT, 'engine', 'target', ...(triple ? [triple] : []), 'release', `moga-denoise${exe}`), dest);
  fs.chmodSync(dest, 0o755);
  if (os === 'macos' && sign) run('codesign', ['--force', '--options', 'runtime', '--timestamp', '--sign', sign, dest]);
}

/** CEF's runtime for plat/arch into `dir`, made smaller: libcef without its debug symbols (1.4 GB to 272 MB on Linux)
 * and one locale (CEF's own strings, en-US; pages read the person's language from Chromium's ICU, not from these).
 * On macOS the framework is signed with the app's identity, so moga-gpu (hardened runtime) may load it. */
async function carryCef(plat: string, arch: string, dir: string, sign?: string) {
  await cefRuntime(plat, arch, dir);
  const locales = path.join(dir, 'locales');
  if (fs.existsSync(locales)) for (const f of fs.readdirSync(locales)) if (f !== 'en-US.pak') fs.rmSync(path.join(locales, f), { recursive: true });
  if (plat === 'linux' && process.platform === 'linux') {
    run('strip', ['--strip-unneeded', path.join(dir, 'libcef.so')]);
    // chrome-sandbox is a setuid helper MOGA never uses (pages run with --no-sandbox in the engine's own process)
    fs.rmSync(path.join(dir, 'chrome-sandbox'), { force: true });
  }
  if (plat === 'darwin' && sign) {
    const framework = path.join(dir, path.dirname(cefLib('darwin')));
    run('codesign', ['--force', '--deep', '--options', 'runtime', '--timestamp', '--sign', sign, framework]);
  }
}

/** Empties the parts again: a build from source carries no engine. */
export function clearEngine() {
  fs.mkdirSync(path.dirname(partPath(0)), { recursive: true });
  for (let i = 0; i < PARTS; i++) fs.writeFileSync(partPath(i), '');
  fs.writeFileSync(sizePath, '');
}

if (import.meta.main) {
  const host = process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : process.platform;
  await buildEngine(flag('os') ?? host, flag('arch') ?? process.arch, { sign: flag('sign'), npm: !argv.includes('--no-npm') });
}
