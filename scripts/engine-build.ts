// The MOGA the desktop app carries (studio/features/engine.ts): Node, MOGA's bundled CLI with its npm packages, and
// ffmpeg and ffprobe, packed as studio/engine/engine.tar.gz for one OS and architecture. `studio-release.ts package`
// runs it before each `nsh package` and empties the parts again after, so a build from source carries none.
//
//   node scripts/engine-build.ts [--os macos|windows|linux] [--arch arm64|x86_64] [--sign <Developer ID>] [--no-npm]
//
// Node is the version running this script (nodejs.org's official build, signed on macOS and Windows), ffmpeg and
// ffprobe are ffmpeg-static's builds. Claude Code's own binary (an optional package of the Agent SDK, 400 MB) is left
// out: the app's MOGA uses the `claude` the person installed, as the Claude Code engine needs it anyway.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '..');
/** The parts the app carries, slices of one .tar.gz in order (an empty file is a part not used); engine.ts imports each by name. */
export const PARTS = 8;
const PART_SIZE = 60 * 1024 * 1024;
const partPath = (i: number) => path.join(ROOT, 'studio', 'engine', `engine-${i}.tar.gz`);
/** The archive's size in bytes (empty when the app carries none): the app names the unpacked folder by it without reading the parts. */
const sizePath = path.join(ROOT, 'studio', 'engine', 'engine-size.txt');
const FFMPEG_STATIC = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1';

const argv = process.argv.slice(2);
const flag = (k: string) => {
  const i = argv.indexOf(`--${k}`);
  return i < 0 ? undefined : argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : 'true';
};
const run = (cmd: string, args: string[], cwd = ROOT) => execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });

/** What the engine's CLI keeps as installed packages; everything else is bundled into dist/moga.js. */
const KEEP = ['playwright', '@anthropic-ai/claude-agent-sdk', 'esbuild', '@fontsource/', 'three', '@jsquash/'];

/** The CLI bundled with its packages but KEEP, for Node to load as one file. */
async function bundleCli(outfile: string) {
  const { build } = await import('esbuild');
  await build({
    entryPoints: [path.join(ROOT, 'cli/moga.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node26',
    // @jsquash/webp: ops/webp.ts reads its .wasm from the installed package
    external: ['playwright', 'playwright-core', '@anthropic-ai/claude-agent-sdk', 'esbuild', '@jsquash/webp'],
    // packages written for CommonJS call require (and read __dirname) inside the ES module
    banner: {
      js: "import { createRequire as __mogaRequire } from 'node:module'; import { fileURLToPath as __mogaPath } from 'node:url'; import { dirname as __mogaDir } from 'node:path'; const require = __mogaRequire(import.meta.url); const __filename = __mogaPath(import.meta.url); const __dirname = __mogaDir(__filename);",
    },
    logLevel: 'warning',
  });
}

async function download(url: string): Promise<Buffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/** Builds the archive for `os`/`arch` (nsh's names) and returns its size in bytes. */
export async function buildEngine(os: string, arch: string, o: { sign?: string; npm?: boolean } = {}): Promise<number> {
  const plat = { macos: 'darwin', windows: 'win32', linux: 'linux' }[os];
  if (!plat) throw new Error(`no engine for ${os}`);
  const a = arch === 'arm64' || arch === 'aarch64' ? 'arm64' : 'x64';
  const out = path.join(ROOT, 'out', 'engine', `${os}-${a}`);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'bin'), { recursive: true });

  // MOGA: the npm package (dist/moga.js and the files it reads), its CLI bundled again with its packages inside: on
  // Windows, Defender scans each new file Node opens (~50 ms each, one after another), and the npm package's 660
  // module files made the first boot take 15-45 s; bundled it is one file. Left beside it, installed: what runs or
  // reads its own package folder (Playwright and its browser installer, the Agent SDK's cli.js, esbuild's binary)
  // and the fonts the stage serves as files.
  if (o.npm !== false || !fs.existsSync(path.join(ROOT, 'out', 'npm'))) run('pnpm', ['npm:package']);
  const moga = path.join(out, 'moga');
  fs.cpSync(path.join(ROOT, 'out', 'npm'), moga, { recursive: true });
  await bundleCli(path.join(moga, 'dist', 'moga.js'));
  const pkg = JSON.parse(fs.readFileSync(path.join(moga, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
  pkg.dependencies = Object.fromEntries(Object.entries(pkg.dependencies).filter(([n]) => KEEP.some((k) => n === k || n.startsWith(k))));
  fs.writeFileSync(path.join(moga, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  // the Agent SDK's peers (its API client, the MCP SDK, zod) are types only to it: sdk.mjs carries what it runs
  run('npm', ['install', '--omit=dev', '--omit=optional', '--legacy-peer-deps', '--no-audit', '--no-fund', '--no-package-lock', '--ignore-scripts'], moga);
  // esbuild's binary is an optional package per OS and arch (left out above with the Agent SDK's 400 MB one): the target's
  const esbuild = JSON.parse(fs.readFileSync(path.join(moga, 'node_modules', 'esbuild', 'package.json'), 'utf8')) as { version: string };
  const bin = path.join(moga, 'node_modules', '@esbuild', `${plat}-${a}`);
  fs.mkdirSync(bin, { recursive: true });
  const tgz = path.join(out, 'esbuild.tgz');
  fs.writeFileSync(tgz, await download(`https://registry.npmjs.org/@esbuild/${plat}-${a}/-/${plat}-${a}-${esbuild.version}.tgz`));
  run('tar', ['-xzf', tgz, '-C', bin, '--strip-components=1']);
  fs.rmSync(tgz);
  // fontsource ships woff beside woff2; Chromium reads woff2
  const fonts = path.join(moga, 'node_modules', '@fontsource');
  for (const f of fs.readdirSync(fonts, { recursive: true }) as string[]) if (f.endsWith('.woff')) fs.rmSync(path.join(fonts, f));

  // Node, this script's version
  const v = process.version;
  const name = `node-${v}-${plat === 'win32' ? 'win' : plat}-${a}`;
  const file = path.join(out, plat === 'win32' ? `${name}.zip` : `${name}.tar.gz`);
  fs.writeFileSync(file, await download(`https://nodejs.org/dist/${v}/${path.basename(file)}`));
  run('tar', ['-xf', path.basename(file)], out);
  fs.rmSync(file);
  const node = path.join(out, 'node');
  fs.mkdirSync(node, { recursive: true });
  if (plat === 'win32') fs.renameSync(path.join(out, name, 'node.exe'), path.join(node, 'node.exe'));
  else {
    fs.mkdirSync(path.join(node, 'bin'));
    fs.renameSync(path.join(out, name, 'bin', 'node'), path.join(node, 'bin', 'node'));
  }
  fs.rmSync(path.join(out, name), { recursive: true, force: true });

  // ffmpeg and ffprobe
  for (const tool of ['ffmpeg', 'ffprobe']) {
    const bytes = gunzipSync(await download(`${FFMPEG_STATIC}/${tool}-${plat}-${a}.gz`));
    const dest = path.join(out, 'bin', plat === 'win32' ? `${tool}.exe` : tool);
    fs.writeFileSync(dest, bytes, { mode: 0o755 });
    if (os === 'macos' && o.sign) run('codesign', ['--force', '--options', 'runtime', '--timestamp', '--sign', o.sign, dest]);
  }

  // on a Mac, moga-capture: WebKit's frames for baking the preview (ops/capture-mac.ts), built by the Xcode tools
  if (os === 'macos') {
    const dest = path.join(out, 'bin', 'moga-capture');
    const target = `${a === 'arm64' ? 'arm64' : 'x86_64'}-apple-macos12`;
    run('swiftc', ['-O', '-swift-version', '5', '-target', target, path.join(ROOT, 'native', 'moga-capture', 'main.swift'), '-o', dest]);
    if (o.sign) run('codesign', ['--force', '--options', 'runtime', '--timestamp', '--sign', o.sign, dest]);
  }

  // one .tar.gz, cut in parts: the app reads an asset in one piece of at most 64 MiB (engine.ts writes each in pieces of
  // at most 8 MiB, joins them and unpacks the whole)
  const whole = path.join(out, 'engine.tar.gz');
  run('tar', ['-czf', whole, '-C', out, 'node', 'moga', 'bin']);
  const bytes = fs.readFileSync(whole);
  fs.rmSync(whole);
  const n = Math.ceil(bytes.length / PART_SIZE);
  if (n > PARTS) throw new Error(`the engine needs ${n} parts; the app has room for ${PARTS} (studio/features/engine.ts)`);
  clearEngine();
  for (let i = 0; i < n; i++) fs.writeFileSync(partPath(i), bytes.subarray(i * PART_SIZE, (i + 1) * PART_SIZE));
  fs.writeFileSync(sizePath, String(bytes.length));
  console.log(`engine ${os}-${a}: ${(bytes.length / 1e6).toFixed(1)} MB in ${n} parts → studio/engine/`);
  return bytes.length;
}

/** Empties the parts again: a build from source carries no engine. */
export function clearEngine() {
  fs.mkdirSync(path.dirname(partPath(0)), { recursive: true });
  for (let i = 0; i < PARTS; i++) fs.writeFileSync(partPath(i), '');
  fs.writeFileSync(sizePath, '');
}

if (import.meta.main) {
  const host = process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : 'linux';
  await buildEngine(flag('os') ?? host, flag('arch') ?? process.arch, { sign: flag('sign'), npm: !argv.includes('--no-npm') });
}
