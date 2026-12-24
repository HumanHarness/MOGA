// An existing path edited on the frame (studio/features/pen-gesture.ts): its anchors stay where the hand left them while
// the write is on its way, as the stage's picture does. The module runs with its window, file and held value stood in.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import * as boxes from '../core/preview-boxes.ts';
import * as penEdit from '../core/pen-edit.ts';
import * as values from '../core/tsx-values.ts';
import * as penTargets from '../studio/features/pen-target.ts';
import * as valueTune from '../studio/features/value-tune.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

type Press = { locationX: number; locationY: number };
type Gesture = {
  editPress(e: Press, k: number): boolean;
  editMove(e: Press, k: number): void;
  editRelease(cancel: boolean): void;
  deleteAnchors(): boolean;
  editView(): { points: { point: number[] }[] } | null;
};
const code = transformSync(readFileSync(new URL('../studio/features/pen-gesture.ts', import.meta.url), 'utf8'), { loader: 'ts', format: 'cjs' }).code;
const file = (d: string) =>
  parseTsx(
    `export default (<Composition id="test" width={640} height={480} duration={3} fps={30}><Path id="p" x={0} y={0} d=${d} stroke="#fff" /></Composition>);`,
  );
const signal = <T>(value: T) => Object.assign(() => value, { set: (next: T) => (value = next) });

function pen(d: string) {
  const open = signal({ path: 'compositions/test.tsx', tree: file(d) });
  const writes: { src: string; done: () => void }[] = [];
  let holding: { source: (v: unknown) => string } | null = null;
  let value: unknown;
  let cancelled = 0;
  const held = {
    hold: (a: typeof holding, v: unknown) => ((holding = a), (value = v)),
    commit: () => new Promise<void>((done) => writes.push({ src: holding!.source(value), done })),
    cancel: () => cancelled++,
  };
  const stubs = {
    scoped: signal,
    scopedComputed: (f: unknown) => f,
    here: () => ({ run: (f: () => void) => f() }),
    playhead: () => 0,
    selection: () => null,
    tokenList: () => [],
    tokenMap: () => ({}),
    DRAG_SLOP: 3,
    held: () => held,
    tsxHeld: (at: object) => ({ ...at, key: 'd' }),
    followed: () => null,
    tsxOpen: open,
    tsxPick: () => ({ kind: 'layer', layer: 'p' }),
  };
  const real: [string, object][] = [
    ['preview-boxes', boxes],
    ['pen-edit', penEdit],
    ['tsx-values', values],
    ['pen-target', penTargets],
    ['value-tune', valueTune],
  ];
  const module = { exports: {} as Gesture };
  runInNewContext(code, { module, require: (name: string) => real.find(([k]) => name.includes(k))?.[1] ?? stubs });
  const g = module.exports;
  const at = (x: number, y: number) => ({ locationX: x, locationY: y });
  return {
    g,
    writes,
    cancelled: () => cancelled,
    points: () => JSON.stringify(g.editView()!.points.map((p) => p.point.map(Math.round))),
    drag(from: [number, number], to: [number, number], meanwhile = () => {}) {
      assert.equal(g.editPress(at(...from), 1), true);
      g.editMove(at(...to), 1);
      meanwhile();
      g.editRelease(false);
    },
    press: (x: number, y: number) => g.editPress(at(x, y), 1),
    async land(i: number, src = writes[i]!.src) {
      open.set({ ...open(), tree: file(src) });
      writes[i]!.done();
      await new Promise((done) => setImmediate(done));
    },
    async refuse(i: number) {
      writes[i]!.done();
      await new Promise((done) => setImmediate(done));
    },
  };
}

for (const [kind, d] of [
  ['static', '"M0 0 L100 0 L100 100"'],
  ['keyed', "{[{ at: 0, value: 'M0 0 L100 0 L100 100' }, { at: 1, value: 'M0 0 L200 0 L200 200' }]}"],
] as const) {
  test(`an anchor let go stays put until the file has it (${kind})`, async () => {
    const s = pen(d);
    s.drag([100, 0], [150, 20]);
    const moved = '[[0,0],[150,20],[100,100]]';
    assert.equal(s.points(), moved, 'the write is on its way');
    // the anchor on screen is the one a press takes, and the next edit starts from it
    s.drag([150, 20], [160, 40], () => void s.land(0));
    assert.equal(s.cancelled(), 0, 'the first write landing leaves the second drag alone');
    assert.equal(s.points(), '[[0,0],[160,40],[100,100]]');
    await s.land(1);
    assert.equal(s.points(), '[[0,0],[160,40],[100,100]]');
  });

  test(`a refused outline goes back to the file's (${kind})`, async () => {
    const s = pen(d);
    s.drag([100, 0], [150, 20]);
    await s.refuse(0);
    assert.equal(s.points(), '[[0,0],[100,0],[100,100]]');
  });

  test(`an anchor added or deleted shows before its write is back (${kind})`, async () => {
    const s = pen(d);
    s.press(50, 0);
    assert.equal(s.points(), '[[0,0],[50,0],[100,0],[100,100]]');
    s.g.deleteAnchors();
    assert.equal(s.points(), '[[0,0],[100,0],[100,100]]');
    await s.land(0);
    assert.equal(s.points(), '[[0,0],[100,0],[100,100]]', 'the older write does not bring the anchor back');
    await s.land(1);
    assert.equal(s.points(), '[[0,0],[100,0],[100,100]]');
  });
}
