// A keyframe's square dragged on the motion path (studio/features/motion-path.tsx, held-path.ts): the path stays with the
// element the stage draws, while it is dragged and from the release until its values are read again. Both modules run
// with the window, the stage and the server stood in.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import * as boxes from '../core/preview-boxes.ts';
import * as paramNow from '../studio/features/param-now.ts';

type Pt = [number, number];
type Path = { keys: { t: number; at: Pt }[] };
type Edit = { draw(v: Pt): Record<string, Record<string, { still: number }>>; drop(): void };
const code = (file: string) =>
  transformSync(readFileSync(new URL('../studio/features/' + file, import.meta.url), 'utf8'), {
    loader: file.endsWith('tsx') ? 'tsx' : 'ts',
    format: 'cjs',
    jsxFactory: 'jsx',
  }).code;
const signal = <T>(value: T) => Object.assign(() => value, { set: (next: T) => (value = next) });
const tick = () => new Promise((done) => setImmediate(done));

/** An element going from 0 to 100 to 200 on x over two seconds, the playhead on its middle keyframe. */
function studio() {
  const values = (middle: number) => ({
    element: 'dot',
    start: 0,
    fps: 30,
    params: [
      {
        name: 'x',
        prop: 'x',
        value: 0,
        stops: [
          { t: 0, v: 0 },
          { t: 1, v: middle, ease: 'linear' },
          { t: 2, v: 200, ease: 'linear' },
        ],
      },
      { name: 'y', prop: 'y', value: 50 },
    ],
  });
  const version = signal(0);
  const reads: ((middle: number) => void)[] = [];
  const settles: (() => void)[] = [];
  const effects: (() => void)[] = [];
  /** Where the stage draws the element at the playhead: its tuned x, else the document's. */
  let x = 100;
  let edit: Edit;
  const real: Record<string, object> = { 'preview-boxes': boxes, 'param-now': paramNow };
  const stubs: Record<string, unknown> = {
    scoped: signal,
    scopedComputed: (f: unknown) => f,
    scopeEffect: (f: () => void) => effects.push(f),
    untracked: (f: () => unknown) => f(),
    here: () => ({ run: (f: () => void) => f() }),
    picture: (e: Edit) => ({ ...e, key: 'path' }),
    held: () => ({
      hold: (a: Edit, v: Pt) => {
        edit = a;
        const over = a.draw(v).dot;
        if (over?.x) x = over.x.still;
      },
      commit: () => new Promise<void>((done) => settles.push(done)),
      cancel: () => {},
    }),
    rpc: () => new Promise((done) => reads.push((middle) => done(values(middle)))),
    playhead: () => 1,
    timelineComposition: () => 'main',
    paramsVersion: version,
    params: () => null,
    paramsSync: () => ({ s: 'idle' }),
    rows: () => null,
    selection: () => null,
    picksOf: () => [{ layer: 'dot' }],
    followed: () => ({
      boxes: [{ layer: 'dot', frame: { id: 'dot', flat: true, parent: [1, 0, 0, 1, 0, 0], matrix: [1, 0, 0, 1, x, 50], anchorX: 0, anchorY: 0 } }],
    }),
    valueAt: (p: ReturnType<typeof values>, name: string, t: number) => {
      const q = p.params.find((o) => o.name === name)!;
      return q.stops ? paramNow.sampler(q.stops, {}, '')(t) : q.value;
    },
    DRAG_SLOP: 3,
  };
  const run = (file: string) => {
    const module = { exports: {} };
    runInNewContext(code(file), { module, require: (name: string) => real[name.replace(/^.*\//, '').replace(/\.ts$/, '')] ?? stubs });
    return module.exports;
  };
  real['held-path'] = run('held-path.ts');
  const m = run('motion-path.tsx') as {
    pathShown(): Path | null;
    pathPress(e: object, k: number): boolean;
    pathMove(e: object, k: number): boolean;
    pathRelease(): boolean;
  };
  const at = (px: number) => ({ locationX: px, locationY: 50 });
  return {
    m,
    version,
    reads,
    settles,
    settle: async (i: number) => {
      settles[i]!();
      await tick();
      for (const f of effects) f();
    },
    read: async (middle: number) => {
      m.pathShown();
      reads.at(-1)!(middle);
      await tick();
      for (const f of effects) f();
    },
    stage: (now: number) => (x = now),
    edit: () => edit,
    drag: (from: number, to: number) => {
      assert.equal(m.pathPress(at(from), 1), true);
      m.pathMove(at(to), 1);
    },
    /** Each square's x on the frame, without the bend the drawing adds. */
    xs: () => JSON.stringify(m.pathShown()!.keys.map((k) => Math.round(k.at[0]))),
  };
}

test('the path under a drag does not also follow the element the stage moves with it', async () => {
  const s = studio();
  await s.read(100);
  assert.equal(s.xs(), '[0,100,200]');
  s.drag(100, 140);
  assert.equal(s.xs(), '[0,100,200]');
});

test('a square let go stays where it is until its values are read again, then an undo shows', async () => {
  const s = studio();
  await s.read(100);
  s.drag(100, 140);
  s.m.pathRelease();
  assert.equal(s.xs(), '[0,140,200]', 'the write is on its way');
  s.version.set(1);
  s.m.pathShown();
  await s.settle(0);
  assert.equal(s.xs(), '[0,140,200]', 'the stage has it, the values are not read yet');
  await s.read(140);
  assert.equal(s.xs(), '[0,140,200]');
  s.version.set(2);
  s.stage(100);
  await s.read(100);
  assert.equal(s.xs(), '[0,100,200]');
});

test('a write that did not land lets the square go back', async () => {
  const s = studio();
  await s.read(100);
  s.drag(100, 140);
  s.m.pathRelease();
  s.stage(100);
  await s.settle(0);
  assert.equal(s.xs(), '[0,100,200]');
});

test('the square let go is pressed where it shows, and its settling leaves the next drag alone', async () => {
  const s = studio();
  await s.read(100);
  s.drag(100, 140);
  s.m.pathRelease();
  const first = s.edit();
  s.drag(140, 170);
  await s.settle(0);
  first.drop();
  s.m.pathRelease();
  assert.equal(s.xs(), '[0,170,200]');
});
