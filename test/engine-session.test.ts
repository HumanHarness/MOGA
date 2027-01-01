// A project's engine kept running for stills (ops/engine-session.ts): one process for many stills, a width shrunk on the
// GPU, a still stopped part way leaving the next one its own answers, an ended engine started again, a composition
// with `<Html>` layers left to the command line, and the same pixels as the command line draws (its faces found as
// `--source` finds them). Needs moga-gpu built (cd engine && cargo build --release --bin moga-gpu, or MOGA_GPU).
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import childProcess, { execFileSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { Effect, Fiber } from 'effect';
import { PNG } from 'pngjs';
import { sessionChildren, waitForReap } from './session-children.ts';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { setMemoryCap, memoryCap } from '../ops/memory.ts';
import { letGoOfEngine, keptEngines, sessionStills } from '../ops/engine-session.ts';
import { engineStills } from '../ops/engine-draw.ts';
import { others } from '../ops/memory-ledger.ts';
import { home } from '../ops/projects.ts';
import { engineBinary, engineMemoryArgs } from '../ops/engine-render.ts';

const real = engineBinary();
const skip = !fs.existsSync(real) && 'moga-gpu is not built';

test('cancelling a one-shot draw stops its child and frees its holding', async (t) => {
  const dir = project(t);
  const controller = new AbortController();
  const spawn = childProcess.spawn;
  let pid = 0;
  const stub = t.mock.method(childProcess, 'spawn', (bin: string, args: string[]) => {
    assert.equal(bin, engineBinary());
    if (args.includes('--summary')) return spawn(process.execPath, ['-e', 'console.log(JSON.stringify({composition:{fps:30}}))']);
    assert.deepEqual(args.slice(-3), engineMemoryArgs());
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)']);
    pid = child.pid!;
    const memory = path.join(home(), 'memory');
    fs.mkdirSync(memory, { recursive: true });
    fs.writeFileSync(path.join(memory, pid + '.json'), JSON.stringify({ pid, mib: 32, what: 'engine', at: Date.now() }));
    child.once('spawn', () => controller.abort());
    return child;
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(engineStills(dir, 'compositions/film.tsx', [0], { outDir: out() }, controller.signal), { name: 'AbortError' });
    assert.ok(pid);
    assert.equal(
      others().some((h) => h.pid === pid),
      false,
    );
    assert.equal(fs.existsSync(path.join(home(), 'memory', pid + '.json')), false);
  } finally {
    stub.mock.restore();
    syncBuiltinESMExports();
  }
});

const film = `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={4}>
    <Rect id="ground" w={320} h={180} x={160} y={90} fill="#202020" />
    <Rect id="plate" w={100} h={60} x={[{ at: 0, value: 60 }, { at: 4, value: 260 }]} y={90} fill="#ff0000" />
    <Text id="t" x={160} y={150} text="Covers" size={28} color="#ffffff" />
  </Composition>
);
`;

function project(t: TestContext, source = film) {
  const dir = tmpProject();
  t.after(() => letGoOfEngine(path.resolve(dir)));
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), source);
  return dir;
}
const out = () => fs.mkdtempSync(path.join(os.tmpdir(), 'session-'));
const read = (file: string) => PNG.sync.read(fs.readFileSync(file));
/** Every process of this computer, a line each: its pid and its command line. */
const processes = () =>
  process.platform === 'win32'
    ? execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }'], {
        encoding: 'utf8',
        windowsHide: true,
      })
    : execFileSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8' });
/** The pids of the moga-gpu --serve processes started for `dir`. */
const serving = (dir: string) =>
  processes()
    .split('\n')
    .filter((l) => l.includes('--serve') && l.includes(`--media ${path.resolve(dir)}`))
    .map((l) => Number(l.trim().split(/\s+/)[0]));

test('stills of a project are drawn by one engine kept running', { skip }, async (t) => {
  const dir = project(t);
  const a = await Effect.runPromise(sessionStills(dir, 'compositions/film.tsx', [0, 60], { outDir: out() }));
  const pids = serving(dir);
  assert.equal(pids.length, 1);
  const b = await Effect.runPromise(sessionStills(dir, 'compositions/film.tsx', [119], { outDir: out() }));
  assert.deepEqual(serving(dir), pids, 'the same engine draws the next still');
  assert.deepEqual(
    [...a!, ...b!].map((s) => [s.frame, s.t]),
    [
      [0, 0],
      [60, 2],
      [119, 119 / 30],
    ],
  );
  const p = read(a![1]!.file);
  assert.deepEqual([p.width, p.height], [320, 180]);
  // the plate half way across at 2 s
  const at = (x: number, y: number) => [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4)];
  assert.ok(at(160, 90)[0]! > 200 && at(160, 90)[1]! < 60, `plate: ${at(160, 90)}`);

  // an edit to the source is loaded again
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film.replace('#ff0000', '#00ff00'));
  const [c] = (await Effect.runPromise(sessionStills(dir, 'compositions/film.tsx', [60], { outDir: out() })))!;
  const q = read(c!.file);
  const i = (90 * q.width + 160) * 4;
  assert.ok(q.data[i + 1]! > 200 && q.data[i]! < 60, 'drawn from the edited source');
});

test('of the projects drawn one after another only the last keeps its engine waiting', { skip }, async (t) => {
  const [a, b] = [project(t), project(t)];
  const still = (dir: string) => Effect.runPromise(sessionStills(dir, 'compositions/film.tsx', [0], { outDir: out() }));
  await still(a);
  assert.equal(keptEngines(), 1);
  const first = serving(a);
  await still(b);
  assert.equal(keptEngines(), 1);
  for (let i = 0; i < 100 && serving(a).length; i++) await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual([first.length, serving(a).length], [1, 0]);
  // drawing at once, neither ends the other's
  const both = await Promise.all([still(a), still(b), still(a)]);
  assert.ok(both.every((s) => s?.length === 1));
  assert.equal(keptEngines(), 1);
  // it draws the same after it let go of what it drew with
  const last = serving(a).length ? a : b;
  const before = fs.readFileSync((await still(last))![0]!.file);
  await new Promise((r) => setTimeout(r, 1500));
  const pids = serving(last);
  assert.deepEqual(fs.readFileSync((await still(last))![0]!.file), before);
  assert.deepEqual(serving(last), pids);
});

test('a font added to the project is drawn by the next still, and no engine is left over', { skip }, async (t) => {
  const dir = project(t, film.replace('size={28}', 'size={28} font="Mine"'));
  const draw = async () => {
    const [still] = (await Effect.runPromise(sessionStills(dir, 'compositions/film.tsx', [0], { outDir: out() })))!;
    return fs.readFileSync(still!.file);
  };
  const before = await draw();
  assert.deepEqual(await draw(), before);
  fs.mkdirSync(path.join(dir, 'fonts'));
  fs.copyFileSync(
    path.join(import.meta.dirname, '../node_modules/@fontsource/noto-serif/files/noto-serif-latin-700-normal.woff2'),
    path.join(dir, 'fonts/mine.woff2'),
  );
  fs.writeFileSync(path.join(dir, 'fonts/fonts.css'), '@font-face { font-family: "Mine"; src: url("mine.woff2"); font-weight: 400; }');
  assert.notDeepEqual(await draw(), before);
  assert.equal(keptEngines(), 1);
  // taken out again: the text is back in the fallback
  fs.rmSync(path.join(dir, 'fonts'), { recursive: true });
  assert.deepEqual(await draw(), before);
});

test('a still asked at a width is shrunk on the GPU, in proportion', { skip }, async (t) => {
  const dir = project(t);
  const [s] = (await Effect.runPromise(sessionStills(dir, 'compositions/film.tsx', [60], { outDir: out(), width: 160 })))!;
  const p = read(s!.file);
  assert.deepEqual([p.width, p.height], [160, 90]);
  const i = (45 * 160 + 80) * 4;
  assert.ok(p.data[i]! > 200 && p.data[i + 1]! < 60, 'the plate at half size');
});

test('a still stopped part way leaves the next one its own answers, and an ended engine is started again', { skip }, async (t) => {
  const dir = project(t);
  const children = sessionChildren(t, path.resolve(dir));
  const frames = Array.from({ length: 40 }, (_, f) => f * 3);
  const fiber = Effect.runFork(sessionStills(dir, 'compositions/film.tsx', frames, { outDir: out() }));
  await new Promise((r) => setTimeout(r, 30));
  await Effect.runPromise(Fiber.interrupt(fiber));
  const [s] = (await Effect.runPromise(sessionStills(dir, 'compositions/film.tsx', [0], { outDir: out(), width: 160 })))!;
  assert.equal(read(s!.file).width, 160, 'the answer read is the one asked');

  const pids = serving(dir);
  assert.equal(pids.length, 1);
  const holding = path.join(home(), 'memory', pids[0] + '.json');
  assert.equal(JSON.parse(fs.readFileSync(holding, 'utf8')).what, 'engine');
  const child = children.find((c) => c.pid === pids[0]);
  assert.ok(child, 'the engine belongs to this test process');
  await assert.rejects(waitForReap(child, 0), /still present/, 'a live engine must not pass the exit check');
  assert.ok(child.kill('SIGKILL'));
  await assert.rejects(waitForReap(child, 0), /still (present|gone without exit notification)/, 'sending a signal alone does not prove exit');
  await waitForReap(child);
  others();
  assert.equal(fs.existsSync(holding), false, 'the next reader removes the killed engine’s holding');
  const [restarted] = (await Effect.runPromise(sessionStills(dir, 'compositions/film.tsx', [30], { outDir: out() })))!;
  assert.equal(read(restarted!.file).width, 320);
  assert.equal(serving(dir).length, 1);
});

test('a composition with <Html> layers is left to the command line', { skip }, async (t) => {
  const dir = project(t, film.replace('  </Composition>', '    <Html id="page" src="page/index.html" w={320} h={180} x={160} y={90} />\n  </Composition>'));
  fs.mkdirSync(path.join(dir, 'page'));
  fs.writeFileSync(path.join(dir, 'page', 'index.html'), '<p>hi</p>');
  assert.equal(await Effect.runPromise(sessionStills(dir, 'compositions/film.tsx', [0], { outDir: out() })), null);
});

test('a still from the engine kept running is the one the command line draws', { skip }, async (t) => {
  const dir = project(t);
  const prev = process.env.MOGA_GPU;
  process.env.MOGA_GPU = real;
  try {
    const [cli] = await engineStills(dir, 'compositions/film.tsx', [75], { outDir: out() });
    const [kept] = (await Effect.runPromise(sessionStills(dir, 'compositions/film.tsx', [75], { outDir: out() })))!;
    assert.ok(read(cli!.file).data.equals(read(kept!.file).data), 'the same pixels, text included');
  } finally {
    if (prev === undefined) delete process.env.MOGA_GPU;
    else process.env.MOGA_GPU = prev;
  }
});

test('a still with a video no decoder draws fails and names it', { skip }, async (t) => {
  const dir = project(
    t,
    `export default (<Composition id="film" width={128} height={64} fps={25} duration={1}><Video id="v" src="media/broken.mp4" x={64} y={32} w={128} h={64} /></Composition>);\n`,
  );
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media', 'broken.mp4'), 'not a video');
  const ctx = createContext(dir);
  await assert.rejects(registry.run('export_frame', { composition: 'film', out: 'out/f.png' }, ctx), /frame 0: .*media\/broken\.mp4/);
  assert.equal(fs.existsSync(path.join(dir, 'out/f.png')), false);
  await ctx.renderer.close();
});

test('a kept engine takes a changed pool on its next idle draw', async (t) => {
  const dir = project(t);
  const old = memoryCap();
  const starts: string[][] = [];
  const exits: Promise<void>[] = [];
  const spawn = childProcess.spawn;
  const stub = t.mock.method(childProcess, 'spawn', (_bin: string, args: string[]) => {
    assert.ok(!fs.existsSync(path.join(home(), 'memory', process.pid + '.json')));
    starts.push(args.slice(-3));
    const p = spawn(
      process.execPath,
      [
        '-e',
        `
      process.stdin.on('data', () => {
        const json = Buffer.from(JSON.stringify({error:'test reply'}));
        const len = Buffer.alloc(4);
        len.writeUInt32LE(json.length);
        process.stdout.write(Buffer.concat([len,json,Buffer.alloc(4)]));
      });
    `,
      ],
      { windowsHide: true },
    );
    p.stdin.once('finish', () => p.ref());
    exits.push(new Promise<void>((resolve) => p.once('close', () => resolve())));
    return p;
  });
  syncBuiltinESMExports();
  try {
    for (const cap of [2, 2, 1, 1.75]) {
      setMemoryCap(cap);
      await assert.rejects(Effect.runPromise(sessionStills(dir, 'compositions/film.tsx', [0], { outDir: out() })), /test reply/);
    }
    assert.deepEqual(
      starts,
      [2, 1, 1.75].map((cap) => engineMemoryArgs(cap)),
    );
  } finally {
    stub.mock.restore();
    syncBuiltinESMExports();
    setMemoryCap(old);
    letGoOfEngine(path.resolve(dir));
    assert.equal(keptEngines(), 0);
    await Promise.race([Promise.all(exits), new Promise((_, reject) => setTimeout(() => reject(new Error('engine still running')), 5000).unref())]);
  }
});
