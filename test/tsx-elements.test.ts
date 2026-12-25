// set_param and set_props on a TSX composition (ops/registry/tsx-elements.ts): a value set where it rests, a keyframe
// set or made at a moment (the first starting the list), moved, eased and taken away; props written and taken away in
// one change; each refusal writing nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { attrSource } from '../ops/registry/tsx-elements.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

const SOURCE = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={4}>
    <Rect id="plate" w={200} h={100} x={[{ at: 0, value: 200 }, { at: 2, value: 1000 }]} y={200} fill="#6b4f8a" />
  </Composition>
);
`;

function project() {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, SOURCE);
  const ctx = createContext(dir);
  const attrs = () => parseTsx(fs.readFileSync(file, 'utf8')).root[0]!.children[0]!.attrs;
  const run = (name: string, i: Record<string, unknown>) => registry.run(name, { composition: 'film', element: 'plate', ...i }, ctx);
  return { file, attrs, run };
}

test('a value is written as source: text quoted, the rest as an expression, keyframes as the file writes them', () => {
  assert.equal(attrSource('#fff'), '"#fff"');
  assert.equal(attrSource(3), '{3}');
  assert.equal(attrSource(false), '{false}');
  assert.equal(attrSource([{ at: 0, value: 1 }]), '{[{ at: 0, value: 1 }]}');
  assert.equal(attrSource([1, 2]), '{[1,2]}');
});

test('set_param sets a value where it rests, and keyframes at a moment', async () => {
  const { attrs, run } = project();
  assert.deepEqual(await run('set_param', { name: 'y', value: 300 }), { path: 'compositions/film.tsx', element: 'plate', names: ['y'] });
  assert.equal(attrs().y, '{300}');
  await run('set_param', { name: 'x', value: 600, t: 1 });
  assert.equal(attrs().x, '{[{at: 0, value: 200}, {at: 1, value: 600}, {at: 2, value: 1000}]}');
  await run('set_param', { name: 'x', value: 250, t: 0 });
  assert.match(attrs().x!, /^\{\[\{at: 0, value: 250\}/);
  // the first keyframe starts the list
  await run('set_param', { name: 'h', value: 50, t: 1.5 });
  assert.equal(attrs().h, '{[{at: 1.5, value: 50}]}');
  await run('set_param', { name: 'x', t: 1, to: 1.5 });
  await run('set_param', { name: 'x', t: 1.5, ease: 'linear' });
  assert.equal(attrs().x, "{[{at: 0, value: 250}, {at: 1.5, value: 600, ease: 'linear'}, {at: 2, value: 1000}]}");
  await run('set_param', { name: 'x', t: 2, remove: true });
  assert.equal(attrs().x, "{[{at: 0, value: 250}, {at: 1.5, value: 600, ease: 'linear'}]}");
});

test('set_param refuses what it cannot do, writing nothing', async () => {
  const { file, run } = project();
  for (const [i, why] of [
    [{ name: 'x', value: 3 }, /has keyframes: give t/],
    [{ name: 'x', t: 0.5, remove: true }, /no keyframe at 0.5s/],
    [{ name: 'x', t: 0, to: 2 }, /same time/],
    [{ name: 'y', t: 0, split: true }, /no keyframes/],
    [{ name: 'x', fit: {} }, /at least one between/],
    [{ name: 'x', t: 1, split: true, value: 3 }, /no value/],
    [{ name: 'id', value: 'other' }, /rename it/],
  ] as const) {
    await assert.rejects(run('set_param', i), why, JSON.stringify(i));
    assert.equal(fs.readFileSync(file, 'utf8'), SOURCE);
  }
});

test('split and fit keep the motion the engine draws', async () => {
  const { file, run } = project();
  const at = async () => {
    const out: number[] = [];
    for (let f = 0; f <= 60; f += 5) out.push(((await run('element_params', { t: f / 30, stops: false })) as { now: { x: number } }).now.x);
    return out;
  };
  for (const ease of ["'out'", "'in'", '[0.2, 0, 0, 1]', "'hold'"]) {
    fs.writeFileSync(file, SOURCE.replace('value: 1000 }', `value: 1000, ease: ${ease} }`));
    const was = await at();
    await run('set_param', { name: 'x', t: 0.7, split: true });
    const is = await at();
    for (const [i, x] of is.entries()) assert.ok(Math.abs(x - was[i]!) < 0.01, `${ease} at ${i * 5}: ${was[i]} → ${x}`);
  }
  // a swing baked at twenty moments, drawn with three
  const baked = Array.from({ length: 21 }, (_, i) => `{ at: ${i / 10}, value: ${(600 + 400 * Math.sin(i * 0.15 - 0.6)).toFixed(2)} }`);
  fs.writeFileSync(file, SOURCE.replace(/x=\{\[.*?\]\}/, `x={[${baked.join(', ')}]}`));
  const was = await at();
  const r = (await run('set_param', { name: 'x', fit: { count: 3 } })) as { fitted: number; missed_by: number };
  assert.equal(r.fitted, 3);
  const is = await at();
  for (const [i, x] of is.entries()) assert.ok(Math.abs(x - was[i]!) <= r.missed_by + 0.05, `frame ${i * 5}: ${was[i]} → ${x}, said ${r.missed_by}`);
  assert.ok(r.missed_by < 8, String(r.missed_by));
});

test('set_props writes several attributes in one change, null taking one away', async () => {
  const { attrs, run } = project();
  await run('set_props', { props: { fill: '#ffffff', radius: 12, y: null, missing: null } });
  assert.equal(attrs().fill, '"#ffffff"');
  assert.equal(attrs().radius, '{12}');
  assert.equal(attrs().y, undefined);
});

test('set_param and the keyframe operations reach a node inside the element named, by node/attr', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(
    file,
    SOURCE.replace(/ {4}<Rect id="plate"[^\n]*\n/, (r) => `    <Group id="card">\n  ${r}    </Group>\n`),
  );
  const ctx = createContext(dir);
  const plate = () => parseTsx(fs.readFileSync(file, 'utf8')).root[0]!.children[0]!.children[0]!.attrs;
  await registry.run('set_param', { composition: 'film', element: 'card', name: 'plate/y', value: 260 }, ctx);
  assert.equal(plate().y, '{260}');
  await registry.run('move_keyframes', { composition: 'film', keys: [{ element: 'card', value: 'plate/x', t: 2 }], by: 15 }, ctx);
  assert.equal(plate().x, '{[{at: 0, value: 200}, {at: 2.5, value: 1000}]}');
  await registry.run('delete_keyframes', { composition: 'film', keys: [{ element: 'card', value: 'plate/x', t: 0 }] }, ctx);
  assert.equal(plate().x, '{[{at: 2.5, value: 1000}]}');
  await assert.rejects(registry.run('set_param', { composition: 'film', element: 'card', name: 'knob/y', value: 1 }, ctx), /no node `knob`/);
});

test('an edit that would leave the file not compiling is refused, and the file stays as it was', async () => {
  const { file, run } = project();
  const before = fs.readFileSync(file, 'utf8');
  await assert.rejects(run('set_param', { name: 'opacity', value: 95 }), /would not compile after this, so nothing was changed: .*opacity/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});
