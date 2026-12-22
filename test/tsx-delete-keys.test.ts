import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { checkpoint, head } from '../ops/history.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import type { TimelineRows } from '../core/timeline-edit-rpc.ts';

const pick = (t: number, value = 'x', element = 'plate') => ({ element, value, t });

function project(locked = false) {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(
    file,
    `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={4}>
    <Group id="card" locked={${locked}}>
      <Rect id="plate" w={200} h={100} x={[{at: -1, value: 4}, {at: 0, value: 27}, {at: 1, value: 90}]} y={[{at: 1, value: 4e-7}]} />
    </Group>
    <Rect id="other" w={40} h={40} x={[{at: 1, value: 5}, {at: 2, value: 4e-7}]} y={(t) => t * 10} />
  </Composition>
);`,
  );
  const ctx = createContext(dir);
  const base = checkpoint(ctx.project);
  const read = () => fs.readFileSync(file, 'utf8');
  const attrs = () => parseTsx(read()).root[0]!.children[0]!.children[0]!.attrs;
  const run = (name: string, input = {}) => registry.run(name, { composition: 'film', ...input }, ctx);
  const remove = (keys: ReturnType<typeof pick>[], version = head(ctx.project)!.id) => run('delete_keyframes', { keys, base: version });
  const refuse = async (keys: ReturnType<typeof pick>[], why: RegExp, version?: string) => {
    const before = read();
    const id = head(ctx.project)!.id;
    await assert.rejects(remove(keys, version), why);
    assert.equal(read(), before);
    assert.equal(head(ctx.project)!.id, id);
  };
  return { base, read, attrs, run, remove, refuse, history: (op: string) => registry.run(op, {}, ctx) };
}

test('a locked layer protects its nodes through either path', async () => {
  const p = project(true);
  for (const key of [pick(1), pick(1, 'plate/x', 'card')]) await p.refuse([pick(1, 'x', 'other'), key], /locked/);
});

test('a changed value invalidates the whole selection', async () => {
  const p = project();
  await p.run('set_param', { element: 'plate', name: 'x', t: 1, value: 88 });
  await p.refuse([pick(1, 'x', 'other'), pick(1)], /changed/, p.base);
  await p.refuse([pick(1)], /changed/, 'missing-version');
  await p.remove([pick(1, 'x', 'other')], p.base);
  const src = parseTsx(p.read()).root[0]!.children[1]!.attrs.x!;
  assert.match(src, /value: 4e-7/);
});

test('no partial deletion alongside an expression, missing frame or ambiguous rest', async () => {
  const p = project();
  await p.refuse([pick(1), pick(1, 'y', 'other')], /no keyframes|formula/);
  await p.refuse([pick(1), pick(2)], /no keyframe/);
  await p.refuse([pick(1), pick(1, 'x', 'other'), pick(2, 'x', 'other')], /rest|one value/);
});

test('delete on the picked frame, keep exact sole value, restore local zero and undo the batch', async () => {
  const p = project();
  const counts = async () => ((await p.run('timeline_rows')) as TimelineRows).rows.find((r) => r.label === 'plate')?.layer?.keys;
  assert.deepEqual(await counts(), { values: 2, frames: 4 });
  await p.remove([pick(1.01, 'y')]);
  assert.equal(Number(p.attrs().y!.slice(1, -1)), 4e-7);
  assert.deepEqual(await counts(), { values: 1, frames: 3 });
  const before = p.read();
  await p.remove([pick(-1), pick(0), pick(1.01)]);
  assert.equal(p.attrs().x, '{27}');
  assert.equal(await counts(), undefined);
  const after = p.read();
  await p.history('undo');
  assert.equal(p.read(), before);
  await p.history('redo');
  assert.equal(p.read(), after);
});

test('a single numeric key survives as a literal even away from zero', async () => {
  const p = project();
  await p.remove([pick(1, 'y')]);
  assert.equal(Number(p.attrs().y!.slice(1, -1)), 4e-7);
});

test('match selections by composition frame', async () => {
  const p = project();
  await p.remove([pick(1.01)]);
  assert.doesNotMatch(p.attrs().x!, /90/);
});
