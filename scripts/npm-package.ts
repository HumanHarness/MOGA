// The npm package: `npx -y moga-studio mcp` runs the MCP server, `npx -y moga-studio <operation>` the CLI, with no clone.
// Node strips no types inside node_modules, so the CLI (and the MCP server it starts) is bundled into one JavaScript
// file, dist/moga.js; its dependencies stay npm dependencies. Beside it go the files MOGA reads from its own folder at
// run time (REPO in ops/project.ts): the stage page and its TypeScript (the stage server strips types itself), tokens,
// styles, skills and the Studio packaged for the browser (studio-web/), which `moga serve` opens. The converter
// (engine/convert.ts, a program MOGA runs to turn a JSON composition into TSX) is bundled too, as dist/convert.js, with
// the engine library and the packs' components it reads (engine/library, examples/<pack>/components). So is the
// engine's Wasm build (engine/pkg, built here), which the Studio's preview draws with (runtime/engine-serve.ts). The
// sample project is not shipped: it is the official project package @moga/sample(-en) on the Marketplace.
//   pnpm npm:package                     builds out/npm/, the folder `npm publish` sends
//   pnpm npm:package --check             ...then packs it, installs the tarball in a temporary folder and runs it there:
//                                        `moga help`, and the MCP server listing its tools over stdio
// The version is the Studio's (studio/nsh.json), so the app and the package of one release agree.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'out', 'npm');
const NAME = 'moga-studio';
/** Where the official MCP Registry lists the server; npm checks the package claims it (package.json "mcpName"). */
const MCP_NAME = 'io.github.HumanHarness/moga';

/** Read from REPO at run time, so shipped as they are. */
const FILES = ['runtime', 'core', 'tokens', 'styles', 'skills', 'studio-web', 'LICENSE', 'engine/library', 'engine/pkg', ...packComponents()];

/** The components of each pack the engine library draws (engine/convert.ts compares a project's own copy with them). */
export function packComponents(): string[] {
  const library = path.join(ROOT, 'engine', 'library');
  return fs
    .readdirSync(library, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(ROOT, 'examples', d.name, 'components')))
    .map((d) => `examples/${d.name}/components`);
}

const read = (f: string) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const run = (cmd: string, args: string[], cwd = ROOT) => execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });

function packageJson(imports: Set<string>) {
  const root = read('package.json') as { description: string; license: string; engines: Record<string, string>; dependencies: Record<string, string> };
  const pkgOf = (spec: string) =>
    spec
      .split('/')
      .slice(0, spec.startsWith('@') ? 2 : 1)
      .join('/');
  // what the bundle imports, and the fonts and three.js (code layers import it) the stage page loads as files
  const names = new Set([...imports].filter((s) => !s.startsWith('node:')).map(pkgOf));
  for (const d of Object.keys(root.dependencies)) if (d.startsWith('@fontsource/') || d === 'three') names.add(d);
  // project components in TypeScript or JSX are bundled at run time (ops/components.ts loads it by name)
  names.add('esbuild');
  const dependencies: Record<string, string> = {};
  for (const n of [...names].sort()) {
    const range = root.dependencies[n];
    if (!range) throw new Error(`the CLI imports ${n}, which is not in package.json "dependencies"`);
    // a tag ("latest") is no promise to whoever installs it: the version tested here instead
    dependencies[n] = /^[\^~]?\d/.test(range) ? range : '^' + read(`node_modules/${n}/package.json`).version;
  }
  return {
    name: NAME,
    version: read('studio/nsh.json').version as string,
    description: 'Agent-first motion graphics: an MCP server and CLI that let Claude Code, Codex and other agents write, lint and render animated videos.',
    keywords: ['mcp', 'mcp-server', 'motion-graphics', 'animation', 'video', 'agent', 'claude-code', 'codex', 'material-3'],
    homepage: 'https://github.com/HumanHarness/MOGA#readme',
    repository: { type: 'git', url: 'git+https://github.com/HumanHarness/MOGA.git' },
    bugs: 'https://github.com/HumanHarness/MOGA/issues',
    license: root.license,
    mcpName: MCP_NAME,
    type: 'module',
    bin: { moga: 'dist/moga.js' },
    files: ['dist', ...FILES.filter((f) => f !== 'LICENSE')],
    engines: root.engines,
    dependencies,
  };
}

/**
 * The C the engine links (zstd, through zstd-sys) is compiled for wasm32 by cc-rs, which needs a clang that targets
 * wasm32 and an `ar` that indexes wasm objects. Apple's `ar` writes an archive with no symbol index, and rust-lld then
 * stops on undefined ZSTD_* symbols, so on macOS this takes Homebrew's LLVM (`brew install llvm`) unless
 * AR_wasm32_unknown_unknown is already set.
 */
function wasmToolchain(): Record<string, string> {
  if (process.platform !== 'darwin' || process.env.AR_wasm32_unknown_unknown) return {};
  const bin = ['/opt/homebrew/opt/llvm/bin', '/usr/local/opt/llvm/bin'].find((d) => fs.existsSync(path.join(d, 'llvm-ar')));
  if (!bin)
    throw new Error(
      'the Wasm build needs LLVM on macOS (Apple ar cannot index wasm objects): run `brew install llvm`, or set AR_wasm32_unknown_unknown and CC_wasm32_unknown_unknown',
    );
  return { AR_wasm32_unknown_unknown: path.join(bin, 'llvm-ar'), CC_wasm32_unknown_unknown: path.join(bin, 'clang') };
}

/** The engine's Wasm build into engine/pkg, as CI's engine job makes it: the Studio's preview imports
 * /engine/pkg/moga_gpu.js from the stage server (ops/stage-server.ts). Needs wasm-bindgen at the crate's version. */
function buildWasm() {
  execFileSync('cargo', ['build', '--release', '--lib', '--target', 'wasm32-unknown-unknown', '--manifest-path', path.join(ROOT, 'engine', 'Cargo.toml')], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, ...wasmToolchain() },
  });
  run('wasm-bindgen', [
    '--target',
    'web',
    '--out-dir',
    path.join(ROOT, 'engine', 'pkg'),
    path.join(ROOT, 'engine', 'target', 'wasm32-unknown-unknown', 'release', 'moga_gpu.wasm'),
  ]);
}

async function buildPackage() {
  fs.rmSync(OUT, { recursive: true, force: true });
  run('pnpm', ['studio:web']); // the Studio `moga serve` opens in a browser, built from this checkout (needs NSH)
  buildWasm();
  const r = await build({
    entryPoints: [path.join(ROOT, 'cli/moga.ts')],
    outfile: path.join(OUT, 'dist/moga.js'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node26',
    packages: 'external',
    metafile: true,
    logLevel: 'warning',
  });
  // the converter, a program of its own MOGA runs (ops/engine-render.ts converter())
  const c = await build({
    entryPoints: [path.join(ROOT, 'engine/convert.ts')],
    outfile: path.join(OUT, 'dist/convert.js'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node26',
    packages: 'external',
    metafile: true,
    logLevel: 'warning',
  });
  const imports = new Set([r, c].flatMap((b) => Object.values(b.metafile.outputs).flatMap((o) => o.imports.filter((i) => i.external).map((i) => i.path))));
  for (const f of FILES) fs.cpSync(path.join(ROOT, f), path.join(OUT, f), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'docs/npm/README.md'), path.join(OUT, 'README.md'));
  const pkg = packageJson(imports);
  // the MCP Registry entry (server.json, published by .github/workflows/npm-publish.yml) names this very version
  const entry = read('server.json') as { name: string; version: string; packages: { identifier: string; version: string }[] };
  const listed = [entry.version, ...entry.packages.map((p) => p.version)];
  if (entry.name !== MCP_NAME || entry.packages[0]?.identifier !== NAME || listed.some((v) => v !== pkg.version))
    throw new Error(`server.json must list ${MCP_NAME} with ${NAME}@${pkg.version} (its version and its package's version)`);
  fs.writeFileSync(path.join(OUT, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  console.log(`${pkg.name}@${pkg.version} → ${path.relative(ROOT, OUT)}/ (${Object.keys(pkg.dependencies).length} dependencies)`);
  return pkg;
}

/** The MCP server, started from the installed package, answers initialize and lists its tools. */
function listTools(bin: string, cwd: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [bin, 'mcp'], { cwd, stdio: ['pipe', 'pipe', 'inherit'] });
    const timer = setTimeout(() => (p.kill(), reject(new Error('the MCP server did not answer in 60 s'))), 60_000);
    let buf = '';
    p.stdout.on('data', (d: Buffer) => {
      buf += d;
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        const m = JSON.parse(line) as { id?: number; result?: { tools?: { name: string }[] }; error?: unknown };
        if (m.error) return (clearTimeout(timer), p.kill(), reject(new Error(JSON.stringify(m.error))));
        if (m.id === 1) {
          p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
          p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n');
        }
        if (m.id === 2) return (clearTimeout(timer), p.kill(), resolve(m.result!.tools!.map((t) => t.name)));
      }
    });
    p.on('error', reject);
    p.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'npm-package-check', version: '0' } },
      }) + '\n',
    );
  });
}

async function check() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-npm-'));
  try {
    run('npm', ['pack', '--pack-destination', tmp], OUT);
    const tgz = fs.readdirSync(tmp).find((f) => f.endsWith('.tgz'))!;
    console.log(`${tgz}: ${(fs.statSync(path.join(tmp, tgz)).size / 1e6).toFixed(1)} MB`);
    const app = path.join(tmp, 'app');
    fs.mkdirSync(app);
    fs.writeFileSync(path.join(app, 'package.json'), '{"private":true}');
    run('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error', path.join(tmp, tgz)], app);
    const bin = path.join(app, 'node_modules', NAME, 'dist/moga.js');
    run(process.execPath, [bin, 'help'], app);
    const tools = await listTools(bin, app);
    console.log(`✓ moga mcp, installed from the tarball, lists ${tools.length} tools (${tools.slice(0, 5).join(', ')}, ...)`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

await buildPackage();
if (process.argv.includes('--check')) await check();
