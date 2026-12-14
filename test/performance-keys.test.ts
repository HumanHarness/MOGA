import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performanceKeys, type PerformanceInput } from '../core/performance-keys.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { compileTsx, tsxProps } from '../ops/tsx-compile.ts';
import { checkTsx } from '../ops/tsx-parse.ts';
import { REPO, tmpProject } from './helpers.ts';

const stroke: PerformanceInput['takes'][number] = {
  from: 0,
  to: 1000,
  points: [
    { ms: 0, kind: 'down', x: 0, y: 0, pressure: 0.25 },
    { ms: 500, kind: 'move', x: 1, y: 0, pressure: 0.75 },
    { ms: 500.25, kind: 'up', x: 1, y: 0 },
    { ms: 750, kind: 'down', x: 0, y: 1, pressure: 1 },
  ],
};

test('rests, sub-frame releases and the next press all survive a change of range', () => {
  const input = { takes: [stroke] };
  assert.equal(
    performanceKeys({ ...input, channel: 'x', low: 120, high: 0 }).value,
    '{[{at: 0, value: 120}, {at: 0.4, value: 120}, {at: 0.5, value: 0}, {at: 0.50025, value: 0}, {at: 0.75, value: 120, ease: "hold"}]}',
  );
  assert.match(performanceKeys({ ...input, channel: 'pressure' }).value, /at: 0.50025, value: 0, ease: "hold"/);
  assert.match(performanceKeys({ ...input, channel: 'pressed' }).value, /at: 0.50025, value: 0, ease: "hold".*at: 0.75, value: 1, ease: "hold"/);
});

test('a retake cutting a move pins both sides, restores the previous take exactly and leaves the original intact', () => {
  const original = structuredClone(stroke);
  const retake: typeof stroke = {
    from: 425,
    to: 475,
    points: [
      { ms: 425, kind: 'down', x: 1, y: 0 },
      { ms: 475, kind: 'move', x: 0, y: 1 },
    ],
  };
  const { value } = performanceKeys({ takes: [stroke, retake], channel: 'x' });
  assert.equal(
    value,
    '{[{at: 0, value: 0}, {at: 0.4, value: 0}, {at: 0.425, value: 0.25}, {at: 0.425, value: 1, ease: "hold"}, {at: 0.475, value: 0}, {at: 0.475, value: 0.75, ease: "hold"}, {at: 0.5, value: 1}, {at: 0.50025, value: 1}, {at: 0.75, value: 0, ease: "hold"}]}',
  );
  assert.deepEqual(stroke, original);
});

test('MIDI steps handle ties, overlapping takes and a retake through the last instant', () => {
  const cc = (ms: number, value: number) => ({ ms, kind: 'cc' as const, value });
  const takes = [
    { from: 0, to: 500, points: [cc(0, 1), cc(0, 2), cc(250, 8), cc(500, 11)] },
    { from: 100, to: 450, points: [cc(100, 3), cc(200, 5)] },
    { from: 200, to: 500, points: [cc(200, 4), cc(500, 127)] },
  ];
  assert.equal(
    performanceKeys({ takes, channel: 'cc', high: 127 }).value,
    '{[{at: 0, value: 2}, {at: 0.1, value: 3, ease: "hold"}, {at: 0.2, value: 4, ease: "hold"}, {at: 0.5, value: 127, ease: "hold"}]}',
  );
});

test('the operation returns a complete attribute value that survives a TSX write and a fresh read', async () => {
  const dir = tmpProject();
  const file = 'compositions/layers.tsx';
  fs.copyFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), path.join(dir, file));
  const ctx = createContext(dir);
  const { value } = (await registry.run('performance_keys', { takes: [stroke], channel: 'y', high: 540 }, ctx)) as { value: string };
  await registry.run('set_tsx_attr', { path: file, element: 'badge', attr: 'y', value }, ctx);
  const { text } = (await registry.run('read_tsx', { path: file }, createContext(dir))) as { text: string };
  assert.deepEqual(checkTsx(text), []);
  assert.ok(text.includes('y=' + value));
});

test('recorded motion on Solver.wind compiles and can be read back by the Node engine', async () => {
  const dir = tmpProject();
  const file = 'compositions/particles.tsx';
  fs.copyFileSync(path.join(REPO, 'engine/fixture/source/particles.tsx'), path.join(dir, file));
  const ctx = createContext(dir);
  const { value } = (await registry.run('performance_keys', { takes: [stroke], channel: 'x', low: -100, high: 100 }, ctx)) as { value: string };
  await registry.run('set_tsx_attr', { path: file, element: 'fall', attr: 'wind', value }, ctx);
  const summary = await compileTsx(dir, file);
  assert.deepEqual(
    summary.diagnostics.filter((d) => d.severity === 'error'),
    [],
  );
  const props = await tsxProps(dir, file, 'fall', 0.5);
  assert.ok(Array.isArray(props));
  assert.equal(props.find((p) => p.name === 'wind')?.value, 100);
});

test('invalid recordings are refused before returning any source', async () => {
  const ctx = createContext(tmpProject());
  const run = (points: unknown[], channel = 'x') => registry.run('performance_keys', { takes: [{ ...stroke, points }], channel }, ctx);
  await assert.rejects(run([{ ...stroke.points[0], x: 2 }]), /invalid input/);
  await assert.rejects(run([{ ms: 0, kind: 'cc', value: 128 }], 'cc'), /invalid input/);
  await assert.rejects(run(stroke.points, 'cc'), /MIDI/);
  await assert.rejects(run([stroke.points[0], { ...stroke.points[1], pressure: undefined }], 'pressure'), /pressure/);
  await assert.rejects(run([stroke.points[0], stroke.points[2], stroke.points[1]]), /time order/);
  await assert.rejects(run([stroke.points[0], stroke.points[0]]), /Release/);
  await assert.rejects(run([{ ...stroke.points[0], ms: 5 }]), /starts/);
});

const take: typeof stroke = {
  from: 250,
  to: 750,
  points: [
    { ms: 250, kind: 'down', x: 1, y: 0 },
    { ms: 650, kind: 'move', x: 0, y: 1 },
    { ms: 750, kind: 'up', x: 1, y: 1 },
  ],
};
const targets = [
  { element: 'badge', attr: 'x', channel: 'x', low: 100, high: 200 },
  { element: 'title', attr: 'y', channel: 'pressed', high: 90 },
];
const file = 'compositions/layers.tsx';
function layers(x: string) {
  const dir = tmpProject();
  const source = fs.readFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), 'utf8').replace('x={420}', 'x=' + x);
  const filename = path.join(dir, file);
  fs.writeFileSync(filename, source);
  return { dir, ctx: createContext(dir), source, filename };
}

async function sampled(dir: string, element: string, attr: string, times: number[]) {
  return Promise.all(
    times.map(async (t) => {
      const props = await tsxProps(dir, file, element, t);
      assert.ok(Array.isArray(props), JSON.stringify(props));
      const value = props.find((p) => p.name === attr)?.value;
      assert.equal(typeof value, 'number');
      return +Number(value).toFixed(9);
    }),
  );
}

test('apply_take replaces a stretch on two elements, keeps pauses and both outside moves, and undoes both in one step', async () => {
  const { dir, ctx, source, filename } = layers('{[{at: 0, value: 0}, {at: 0.5, value: 40}, {at: 1, value: 80}]}');
  const input = { path: file, take, targets };
  const original = structuredClone(input);
  await registry.run('apply_take', input, ctx);
  assert.deepEqual(input, original);
  assert.deepEqual(await sampled(dir, 'badge', 'x', [0.125, 0.25, 0.5, 0.65, 0.7, 0.75, 0.875]), [10, 200, 200, 100, 150, 60, 70]);
  assert.deepEqual(await sampled(dir, 'title', 'y', [0.125, 0.25, 0.749, 0.75]), [360, 90, 90, 360]);
  const edited = fs.readFileSync(filename, 'utf8');
  await registry.run('apply_take', input, ctx);
  assert.equal(fs.readFileSync(filename, 'utf8'), edited);
  const history = (await registry.run('history', {}, ctx)) as { id: string; op: string }[];
  assert.deepEqual(
    history.map((c) => c.op),
    ['apply_take', 'start'],
  );
  const undo = (await registry.run('undo', {}, ctx)) as { undoes: string };
  assert.equal(undo.undoes, history[0].id);
  assert.equal(fs.readFileSync(filename, 'utf8'), source);
});

test('one invalid target, unsupported cut or malformed take refuses the whole change', async () => {
  const { ctx, source, filename } = layers('{[{at:0, value:0}, {at:1, value:10}]}');
  const run = (target: object, recording = take) => registry.run('apply_take', { path: file, take: recording, targets: [targets[0], target] }, ctx);
  await assert.rejects(run({ ...targets[0], element: 'layers/badge' }), /twice/);
  await assert.rejects(run({ ...targets[0], attr: 'rotate' }), /numeric/);
  await assert.rejects(run({ ...targets[0], attr: 'missing' }), /missing/);
  await assert.rejects(run({ ...targets[1], attr: 'opacity' }), /ease/);
  await assert.rejects(run({ ...targets[1], channel: 'pressure' }), /pressure/);
  await assert.rejects(run({ ...targets[0], element: 'layers', attr: 'fps' }), /keyframe|composition/i);
  await assert.rejects(run(targets[1], { ...take, from: 251 }), /starts/);
  await assert.rejects(run(targets[1], { ...take, to: 250 }), /ends later/);
  await assert.rejects(run(targets[1], { ...take, to: 3001 }), /duration/);
  await assert.rejects(run(targets[1], { ...take, points: [] }), /invalid input/);
  assert.equal(fs.readFileSync(filename, 'utf8'), source);
  assert.deepEqual(await registry.run('history', {}, ctx), []);
});

test('a take at zero preserves the exclusive end key, the following ease and precise values', async () => {
  const { ctx, dir } = layers('{[{at:0,value:7},{at:0.5,value:17,ease:"linear"},{at:1.0000001,value:19.123456789,ease:"out"}]}');
  const result = (await registry.run(
    'apply_take',
    {
      path: file,
      targets: [{ element: 'badge', attr: 'x', channel: 'cc', high: 127 }],
      take: {
        from: 0,
        to: 500,
        points: [
          { ms: 0, kind: 'cc', value: 11 },
          { ms: 500, kind: 'cc', value: 127 },
        ],
      },
    },
    ctx,
  )) as { text: string };
  assert.match(result.text, /at: 0.5, value: 17, ease: "linear".*at: 1.0000001, value: 19.123456789, ease: "out"/);
  assert.deepEqual(await sampled(dir, 'badge', 'x', [0, 0.499, 0.5, 1.1]), [11, 11, 17, 19.123456789]);
});

test('a take cannot leave an invalid numeric range in a second property', async () => {
  const { ctx, source, filename } = layers('{420}');
  await assert.rejects(
    registry.run(
      'apply_take',
      {
        path: file,
        targets: [targets[0], { element: 'title', attr: 'opacity', channel: 'x', high: 2 }],
        take: { ...take, from: 0, to: 800, points: [{ ms: 0, kind: 'down', x: 1, y: 0 }] },
      },
      ctx,
    ),
    /opacity/,
  );
  assert.equal(fs.readFileSync(filename, 'utf8'), source);
});

test('a move at the instant of pressing cannot pull an earlier hold into a retake', async () => {
  const base: typeof stroke = {
    from: 0,
    to: 3000,
    points: [
      { ms: 0, kind: 'down', x: 1, y: 0 },
      { ms: 360, kind: 'up', x: 0.25, y: 0 },
    ],
  };
  const retake: typeof stroke = {
    from: 500,
    to: 1400,
    points: [
      { ms: 500, kind: 'down', x: 0.5, y: 0 },
      { ms: 500, kind: 'move', x: 0.75, y: 0 },
      { ms: 600, kind: 'up', x: 0, y: 0 },
    ],
  };
  const mapping = { channel: 'x', high: 100 } as const;
  const times = [0.4, 0.499, 0.5, 0.55, 1.399, 1.4];
  const expected = [25, 25, 75, 37.5, 0, 25];
  const { dir, ctx } = layers('{420}');
  const put = (take: typeof stroke) => registry.run('apply_take', { path: file, take, targets: [{ element: 'badge', attr: 'x', ...mapping }] }, ctx);
  await put(base);
  await put(retake);
  assert.deepEqual(await sampled(dir, 'badge', 'x', times), expected);
  const full = layers(performanceKeys({ takes: [base, retake], ...mapping }).value);
  assert.deepEqual(await sampled(full.dir, 'badge', 'x', times), expected);
});
