// The npm package: `npx -y moga-studio mcp` runs the MCP server, `npx -y moga-studio <operation>` the CLI, with no clone.
// Node strips no types inside node_modules, so the CLI (and the MCP server it starts) is bundled into JavaScript,
// dist/moga.js and what it loads when used (scripts/bundle.ts); its dependencies stay npm dependencies. Beside it go the files MOGA reads from its own folder at
// run time (REPO in ops/project.ts): the stage page and its TypeScript (the stage server strips types itself), tokens,
// styles, skills and the Studio packaged for the browser (studio-web/), which `moga serve` opens. With them go
// the engine library and the packs' components that convert_project reads (engine/library, examples/<pack>/components),
// and the engine's Wasm build (engine/pkg, built here), which the Studio's preview draws with (runtime/engine-serve.ts).
// What draws stills and videos, moga-gpu, is a package per platform that this one names as optional
// (scripts/engine-package.ts). The sample project is not shipped: it is the official project package @moga/sample(-en)
// on the Marketplace.
//   pnpm npm:package                     builds out/npm/, the folder `npm publish` sends
//   pnpm npm:package --check             ...then packs it, installs the tarball with this computer's engine package
//                                        (scripts/engine-package.ts, from out/npm-engines/) in a temporary folder and runs
//                                        it there: `moga help`, the MCP server listing its tools over stdio, and one frame
//                                        of text, looked at
//   --no-studio                          leaves out the browser Studio and the Wasm it draws with, which need NSH: for
//                                        CI's check and the Docker image, which only run the CLI and the MCP server
// The version is the Studio's (studio/nsh.json), so the app and the package of one release agree.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bundlePrograms } from './bundle.ts';
import { ENGINE_PLATFORMS, enginePackageName } from '../ops/engine-package.ts';
import { blankHalves, NODE_ORT, TEXT_FILM } from './engine-build.ts';
import { ENGINES_OUT, engineTarball } from './engine-package.ts';
import { buildEngineWasm } from './engine-wasm.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'out', 'npm');
const NAME = 'moga-studio';
/** Where the official MCP Registry lists the server; npm checks the package claims it (package.json "mcpName"). */
const MCP_NAME = 'io.github.HumanHarness/moga';

/** What only the browser Studio needs. */
const STUDIO = ['studio-web', 'engine/pkg'];
const withStudio = !process.argv.includes('--no-studio');
/** Read from REPO at run time, so shipped as they are. */
const FILES = [
  'runtime',
  'core',
  'tokens',
  'styles',
  'skills',
  ...(withStudio ? STUDIO : []),
  'LICENSE',
  'engine/library',
  'engine/format/dist/moga_format.wasm',
  'engine/format/dist/full/moga_format.wasm',
  'engine/src/outside/shim.js',
  ...packComponents(),
];

/** The components of each pack the engine library draws (engine/convert.ts compares a project's own copy with them). */
export function packComponents(): string[] {
  const library = path.join(ROOT, 'engine', 'library');
  return fs
    .readdirSync(library, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(ROOT, 'examples', d.name, 'components')))
    .map((d) => `examples/${d.name}/components`);
}

/** Packages carried inside this one, without their install scripts: pnpm 11 and later stop an install at a script nobody
 * allowed (`dsh plugin add moga-studio` installs with it), and neither script is needed. esbuild's only makes its command
 * start faster (its program is a package per platform: the engine's, and the Docker image's on an ARM computer);
 * onnxruntime-web's comes with a package its Node build has inside already.
 *   needs: what of it is run here, in this package's own dependencies instead
 *   dist: the files of dist/ Node runs, of the 141 MB there are for every browser backend */
const CARRIED: Record<
  string,
  {
    needs: (pkg: {
      version: string;
      dependencies?: Record<string, string>;
    }) => Partial<Record<'dependencies' | 'optionalDependencies', Record<string, string>>>;
    dist?: string[];
  }
> = {
  esbuild: {
    needs: ({ version }) => ({ optionalDependencies: Object.fromEntries([...ENGINE_PLATFORMS, 'linux-arm64'].map((p) => [`@esbuild/${p}`, version])) }),
  },
  'onnxruntime-web': {
    needs: ({ dependencies }) => ({ dependencies: { 'onnxruntime-common': dependencies!['onnxruntime-common']! } }),
    dist: NODE_ORT,
  },
};

/** Copies the packages of CARRIED into the package's node_modules, and answers what they need installed beside them. */
function carry() {
  const needs = { dependencies: {} as Record<string, string>, optionalDependencies: {} as Record<string, string> };
  for (const [name, c] of Object.entries(CARRIED)) {
    const from = fs.realpathSync(path.join(ROOT, 'node_modules', name));
    const to = path.join(OUT, 'node_modules', name);
    fs.cpSync(from, to, {
      recursive: true,
      filter: (f) => {
        const at = path.relative(from, f).split(path.sep);
        return at[0] !== 'node_modules' && !(c.dist && at[0] === 'dist' && at[1] && !c.dist.includes(at[1]));
      },
    });
    const pkg = JSON.parse(fs.readFileSync(path.join(from, 'package.json'), 'utf8'));
    const own = c.needs(pkg);
    Object.assign(needs.dependencies, own.dependencies);
    Object.assign(needs.optionalDependencies, own.optionalDependencies);
    for (const k of ['scripts', 'dependencies', 'optionalDependencies', 'devDependencies']) delete pkg[k];
    fs.writeFileSync(path.join(to, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  }
  return needs;
}

const read = (f: string) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const run = (cmd: string, args: string[], cwd = ROOT) => execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });

function packageJson(imports: Set<string>, needs: ReturnType<typeof carry>) {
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
  const version = read('studio/nsh.json').version as string;
  return {
    name: NAME,
    version,
    description:
      'Agent-first motion graphics: an MCP server and CLI that let DeepSeek Harness, Claude Code, Codex and other agents write, lint and render animated videos.',
    keywords: ['mcp', 'mcp-server', 'motion-graphics', 'animation', 'video', 'agent', 'claude-code', 'codex', 'deepseek-harness', 'dsh-plugin', 'material-3'],
    homepage: 'https://github.com/HumanHarness/MOGA#readme',
    repository: { type: 'git', url: 'git+https://github.com/HumanHarness/MOGA.git' },
    bugs: 'https://github.com/HumanHarness/MOGA/issues',
    license: root.license,
    mcpName: MCP_NAME,
    type: 'module',
    bin: { moga: 'dist/moga.js' },
    // a plug-in of DeepSeek Harness too: `dsh plugin add moga-studio` turns the MCP server on there (integrations/dsh)
    dsh: { bundle: { patch: './cordis.patch.yml' } },
    files: ['dist', 'cordis.patch.yml', ...FILES.filter((f) => f !== 'LICENSE')],
    engines: root.engines,
    dependencies: { ...dependencies, ...needs.dependencies },
    bundleDependencies: Object.keys(CARRIED),
    // the engine: npm installs the one for the computer, and of no other version
    optionalDependencies: {
      ...Object.fromEntries(ENGINE_PLATFORMS.map((p) => [enginePackageName(...(p.split('-') as [string, string])), version])),
      ...needs.optionalDependencies,
    },
  };
}

async function buildPackage() {
  fs.rmSync(OUT, { recursive: true, force: true });
  if (withStudio) {
    run('pnpm', ['studio:web']); // the Studio `moga serve` opens in a browser, built from this checkout (needs NSH)
    buildEngineWasm();
  }
  const bundles = await bundlePrograms(path.join(OUT, 'dist'), 'npm');
  const imports = new Set(bundles.flatMap((b) => Object.values(b.outputs).flatMap((o) => o.imports.filter((i) => i.external).map((i) => i.path))));
  for (const f of FILES) fs.cpSync(path.join(ROOT, f), path.join(OUT, f), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'docs/npm/README.md'), path.join(OUT, 'README.md'));
  fs.copyFileSync(path.join(ROOT, 'integrations/dsh/cordis.patch.yml'), path.join(OUT, 'cordis.patch.yml'));
  const pkg = packageJson(imports, carry());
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

/** A still of a film of two texts, drawn by the installed package with nothing of this computer's own MOGA: here
 * everything it looks for is also in the checkout, so what a package lacks shows only outside (#2724, #2879). */
function drawFrame(bin: string, cwd: string) {
  const project = path.join(cwd, 'project');
  fs.mkdirSync(path.join(project, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(project, 'moga.json'), JSON.stringify({ name: 'text', lang: 'en' }));
  fs.writeFileSync(path.join(project, 'compositions', 'film.tsx'), TEXT_FILM);
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('MOGA_'))), MOGA_HOME: path.join(cwd, 'home') };
  const moga = (...args: string[]) => execFileSync(process.execPath, [bin, ...args], { cwd: project, encoding: 'utf8', env });
  console.log(moga('doctor'));
  const said = moga('still', 'film', '0', '--project', project, '--json');
  const file = (JSON.parse(said) as { file: string }[])[0]?.file;
  if (!file) throw new Error(`moga still answered with no file: ${said}`);
  const grey = execFileSync('ffmpeg', ['-v', 'error', '-i', path.resolve(project, file), '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
  const missing = blankHalves(grey, 640);
  if (missing.length) throw new Error(`the installed package drew a still without its ${missing.join(' and ')} text`);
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
    const engine = path.join(ENGINES_OUT, engineTarball(process.platform, process.arch));
    if (!fs.existsSync(engine)) throw new Error(`${engine} is not there: pack this computer's engine first (node scripts/engine-package.ts)`);
    run('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error', path.join(tmp, tgz), engine], app);
    const bin = path.join(app, 'node_modules', NAME, 'dist/moga.js');
    run(process.execPath, [bin, 'help'], app);
    const tools = await listTools(bin, app);
    drawFrame(bin, app);
    console.log('✓ it draws a still with its text');
    console.log(`✓ moga mcp, installed from the tarball, lists ${tools.length} tools (${tools.slice(0, 5).join(', ')}, ...)`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

await buildPackage();
if (process.argv.includes('--check')) await check();
