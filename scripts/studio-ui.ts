// The Studio's interface tests that need no window: each file on studio/test/ci.txt with `nsh test`, without a
// platform, several at once. A test may change the project it opens, so a file that opens the Studio (its `open` is
// studio/test/studio.ts's) gets a copy of the seeded demo and a `moga serve` with a home of its own.
//   node scripts/studio-ui.ts                                      every file on the list
//   node scripts/studio-ui.ts studio/test/palette-quote.test.tsx   these, on the list or not
//   node scripts/studio-ui.ts --busy studio/test/tab-order.test.tsx  then each three times at once on one core, as a
//                                                                  busy runner has it: for a new or changed test
//   MOGA_STUDIO_UI_PART=1/2                                        one part of the list, as CI splits it
//   MOGA_STUDIO_UI_BASE=<commit>                                   then those of them changed since it, --busy
// It needs nsh (node scripts/setup-nsh.ts), ffmpeg for the demo, and builds moga-native the first time.
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { PROVIDERS } from '../agent/providers.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const LIST = 'studio/test/ci.txt';
/** A file still at work after this hangs: it is ended and fails. The longest takes about two minutes. */
const LIMIT_MS = 5 * 60_000;
/** The first file also builds moga-native and its headless runner, which takes 8 minutes on CI with nothing cached. */
const BUILDING_MS = 25 * 60_000;

/** More than there are cores: a test waits for most of its time (a drag's end, a cover, an answer that must not come). */
const AT_ONCE = Math.ceil(os.availableParallelism() * 1.5);
/** `--busy`: how many copies of a file share a core. CI's worst minutes give a test about this much of one. */
const COPIES = 3;

export const listed = (list = LIST) => fs.readFileSync(path.join(REPO, list), 'utf8').split('\n').filter(Boolean);
/** Every n-th file, so that the parts take about as long. */
export function part(files: string[], of = process.env.MOGA_STUDIO_UI_PART): string[] {
  if (!of) return files;
  const [k, n] = of.split('/').map(Number);
  if (!(k! >= 1 && k! <= n!)) throw new Error(`MOGA_STUDIO_UI_PART is k/n, not ${of}`);
  return files.filter((_, i) => i % n! === k! - 1);
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });
const ended = (p: ChildProcess) =>
  new Promise<number | null>((resolve) => (p.exitCode !== null || p.signalCode ? resolve(p.exitCode) : p.once('exit', resolve)));

/** The command, held to `core` with all it starts. */
const on = (core: number | undefined, command: string, args: string[]): [string, string[]] =>
  core === undefined ? [command, args] : ['taskset', ['-c', String(core), command, ...args]];

/** `node <args>`, until `stop`, once it says the address it answers at (`says` finds it in its output, kept in `at`). */
async function answering(args: string[], says: RegExp, at: string, env: NodeJS.ProcessEnv = {}, core?: number) {
  const log = fs.openSync(at, 'w');
  const p = spawn(...on(core, process.execPath, args), {
    cwd: REPO,
    env: { ...process.env, MOGA_FILE_MANAGER: 'off', ...env },
    stdio: ['ignore', log, log],
  });
  const stop = async () => {
    p.kill();
    await ended(p);
    fs.closeSync(log);
  };
  const until = Date.now() + 60_000;
  let url: string | undefined;
  while (!(url = says.exec(fs.readFileSync(at, 'utf8'))?.[1])) {
    if (p.exitCode !== null || Date.now() > until) {
      await stop();
      throw new Error(`${args.slice(0, 2).join(' ')} did not start:\n${fs.readFileSync(at, 'utf8')}`);
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return { url, stop };
}
/** Where nothing answers: no test reads the online library or anything else a person can change meanwhile. */
const NOBODY = 'http://127.0.0.1:9';
/** This machine's own keys of model services, taken away: what a test sees is the same on every machine. */
const NO_KEYS = Object.fromEntries(PROVIDERS.flatMap((p) => (p.env ? [[p.env, '']] : [])));
/** A `moga serve` on this project, with a home of its own, and the same agent ready on every machine: `model`. */
async function serve(project: string, at: string, model: string, core?: number) {
  const port = await freePort();
  const args = ['cli/moga.ts', 'serve', '--project', project, '--port', String(port)];
  // its address has a key in it (docs/decisions/shared-serve.md#door)
  const env = { ...NO_KEYS, MOGA_HOME: path.join(at, 'home'), MOGA_HUB_URL: NOBODY, MOGA_AGENT_URL: `${model}/v1`, OPENCODE_GO_API_KEY: 'stub' };
  return answering(args, /^MOGA → (http:\/\/\S+?)\/(?:\s|$)/m, path.join(at, 'serve.log'), env, core);
}

/** Resolves once every picture and video of the project `url` serves has its placeholder. */
async function drawn(url: string) {
  for (const until = Date.now() + 120_000; ; await new Promise((r) => setTimeout(r, 200))) {
    const r = await fetch(`${url}/api/ops/browse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"deep":true}' });
    const said = (await r.json()) as { result?: { items: { kind: string; name: string; media?: string; placeholder?: string }[] }; error?: unknown };
    if (!said.result) throw new Error(`browse: ${JSON.stringify(said.error)}`);
    const left = said.result.items.filter((i) => (i.kind === 'reference' || (i.kind === 'media' && i.media === 'image')) && !i.placeholder);
    if (!left.length) return;
    if (Date.now() > until) throw new Error(`no placeholder: ${left.map((i) => i.name).join(', ')}`);
  }
}

async function run(file: string, demo: string, scratch: string, model: string, most: number, core?: number): Promise<boolean> {
  const at = fs.mkdtempSync(path.join(scratch, 'file-'));
  const start = Date.now();
  let out = '';
  let code: number | null = null;
  const opens = /from '\.\/studio'/.test(fs.readFileSync(path.join(REPO, file), 'utf8'));
  if (opens) fs.cpSync(demo, path.join(at, 'project'), { recursive: true, preserveTimestamps: true });
  const served = opens ? await serve(path.join(at, 'project'), at, model, core) : undefined;
  try {
    const p = spawn(...on(core, 'nsh', ['test', path.relative('studio', file)]), {
      cwd: path.join(REPO, 'studio'),
      env: { ...process.env, MOGA_TEST_THEME: 'light', ...(served && { MOGA_SERVER: served.url, MOGA_HOME: path.join(at, 'home') }) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (out += d));
    const limit = setTimeout(() => {
      out += `\nended after ${most / 1000} s\n`;
      p.kill('SIGKILL');
    }, most);
    code = await ended(p);
    clearTimeout(limit);
  } finally {
    await served?.stop();
    fs.rmSync(at, { recursive: true, force: true });
  }
  console.log(`${code === 0 ? '✓' : '✗'} ${file} (${((Date.now() - start) / 1000).toFixed(1)} s)`);
  // what a development build says about the app's own code says nothing about the failure
  if (code !== 0) console.log(out.replace(/^warn .*\n/gm, ''));
  return code === 0;
}

/** Those of `files` that a pull request on `base` adds or changes. */
function changed(files: string[], base: string): string[] {
  const names = execFileSync('git', ['diff', '--name-only', '--diff-filter=d', '-z', base, 'HEAD', '--', 'studio/test'], { cwd: REPO, encoding: 'utf8' });
  const has = new Set(names.split('\0'));
  return files.filter((f) => has.has(f));
}
/** The cores this process may use (Linux: `taskset`, or a container, can leave it some of them only). */
function cores(): number[] {
  const list = /^Cpus_allowed_list:\s*(\S+)/m.exec(fs.readFileSync('/proc/self/status', 'utf8'))![1]!;
  return list.split(',').flatMap((r) => {
    const [from, to = from] = r.split('-').map(Number);
    return Array.from({ length: to! - from! + 1 }, (_, i) => from! + i);
  });
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const named = args.filter((a) => a !== '--busy');
  const files = named.length ? named : part(listed());
  const base = process.env.MOGA_STUDIO_UI_BASE;
  const busy = args.includes('--busy') ? files : base ? changed(files, base) : [];
  if (busy.length && process.platform !== 'linux') throw new Error('--busy holds a test to one core with taskset: run it on Linux');
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-studio-ui-'));
  try {
    const seeded = execFileSync(process.execPath, ['scripts/studio-seed.ts', '--tracks', '--units', '--nested', '--subtitles'], {
      cwd: REPO,
      encoding: 'utf8',
      env: { ...process.env, MOGA_HOME: path.join(scratch, 'seed-home'), TMPDIR: scratch },
    });
    const demo = seeded.trim().split('\n').at(-1)!;
    const port = await freePort();
    const model = await answering(
      ['scripts/slow-model.ts', '--port', String(port), '--steps', '2'],
      /^slow model on (http:\/\/\S+)\/v1$/m,
      path.join(scratch, 'model.log'),
    );
    // opened once, which converts it to TSX, and its library read until every picture has its placeholder: each copy then
    // opens at once, where it ran ffmpeg some twenty times, beside as many for every other test
    const first = await serve(demo, scratch, model.url);
    try {
      await drawn(first.url);
    } finally {
      await first.stop();
    }
    const test = (f: string, most = LIMIT_MS, core?: number) => run(f, demo, scratch, model.url, most, core);
    /** Each file by the next worker that is free; says which failed. */
    const all = async (list: string[], workers: ((f: string) => Promise<boolean>)[]) => {
      const left = [...list];
      const failed: string[] = [];
      const work = async (one: (f: string) => Promise<boolean>) => {
        for (let f = left.shift(); f; f = left.shift()) if (!(await one(f))) failed.push(f);
      };
      await Promise.all(workers.map(work));
      console.log(`${list.length - failed.length} of ${list.length} files passed`);
      if (failed.length) {
        console.log(`failed: ${failed.sort().join(' ')}`);
        process.exitCode = 1;
      }
    };
    // moga-native is built once, by the first file, and not by each at the same time
    let built: Promise<boolean> | undefined;
    const one = async (f: string) => {
      if (!built) return (built = test(f, BUILDING_MS));
      await built;
      return test(f);
    };
    await all(files, Array(AT_ONCE).fill(one));
    if (busy.length) {
      console.log(`\n${COPIES} copies at once on one core (AGENTS.md, "The Studio's interface tests"): ${busy.join(' ')}`);
      const thrice = (core: number) => async (f: string) => (await Promise.all(Array.from({ length: COPIES }, () => test(f, LIMIT_MS, core)))).every(Boolean);
      await all(busy, cores().map(thrice));
    }
    await model.stop();
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}
