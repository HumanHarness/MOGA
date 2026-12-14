// The timeline's edits of a TSX composition (core/tsx-time.ts, ops/registry/tsx-timeline.ts): an element moved keeps
// its keyframes with it; a head trim keeps what is on screen at its time (keyframes and a video's offset move back); a
// tail trim changes its duration; a cut makes two elements that play as the one did; a shape or a video, with no time
// of its own, timed by the group that holds it for that; keyframes moved, eased and removed; each refusal leaving the
// file as it was. Through the operations, as MCP and the Studio call them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { timeEdit, windowOf } from '../core/tsx-time.ts';
import { findElement } from '../core/tsx-attr.ts';
import { valueOf } from '../core/tsx-values.ts';
import type { TsxTree } from '../core/tsx-tree.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

const SOURCE = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={4}>
    <Group id="card" start={1} duration={2}>
      <Rect id="plate" w={200} h={100} x={[{ at: 0, value: 200 }, { at: 1, value: 600 }, { at: 2, value: 1000 }]} y={200} fill="#6b4f8a" />
    </Group>
    <Group id="clip@time" start={0.5} duration={3}>
      <Video id="clip" src="media/a.mp4" offset={2} />
    </Group>
  </Composition>
);
`;

const ok = (r: ReturnType<typeof timeEdit>): TsxTree => {
  assert.ok(r.ok, r.ok ? '' : r.why);
  return r.tree;
};
const el = (t: TsxTree, name: string) => {
  const f = findElement(t, name);
  assert.ok(!('why' in f));
  return f;
};
const win = (t: TsxTree, name: string) => windowOf(t, el(t, name).path) as { start: number; end: number };
const stops = (t: TsxTree, name: string, attr: string) => {
  const v = valueOf(el(t, name).el.attrs[attr]!);
  assert.equal(v.kind, 'keys');
  return v.kind === 'keys' ? v.stops.map((s) => [s.at, s.value]) : [];
};

test('a move changes where an element starts, and its keyframes go with it', () => {
  const t = ok(timeEdit(parseTsx(SOURCE), { edit: 'move', elements: ['card'], by: 0.5 }));
  assert.deepEqual(win(t, 'card'), { start: 1.5, end: 3.5, parentStart: 0 });
  assert.deepEqual(win(t, 'plate'), { start: 1.5, end: 3.5, parentStart: 1.5 });
  assert.deepEqual(stops(t, 'plate', 'x'), stops(parseTsx(SOURCE), 'plate', 'x'));
  const r = timeEdit(parseTsx(SOURCE), { edit: 'move', elements: ['card'], by: -2 });
  assert.ok(!r.ok && /before the composition/.test(r.why));
});

test('a head trim keeps what is on screen at its time; a tail trim changes the length', () => {
  const t = ok(timeEdit(parseTsx(SOURCE), { edit: 'trim', elements: ['clip'], edge: 'head', by: 1 }));
  assert.deepEqual(win(t, 'clip'), { start: 1.5, end: 3.5, parentStart: 1.5 });
  assert.equal(el(t, 'clip').el.attrs.offset, '{3}', 'the clip shows from a second further in');
  // plate has no time of its own: a group now holds it for that, its keyframes staying at their times
  const k = ok(timeEdit(parseTsx(SOURCE), { edit: 'trim', elements: ['film/card/plate'], edge: 'head', by: 0.5 }));
  assert.deepEqual(
    el(k, 'card').el.children.map((c) => [c.tag, c.id]),
    [['Group', 'plate@time']],
  );
  assert.equal(el(k, 'plate').el.attrs.start, undefined);
  assert.deepEqual(win(k, 'plate'), { start: 1.5, end: 3, parentStart: 1.5 });
  assert.deepEqual(stops(k, 'plate', 'x'), [
    [-0.5, 200],
    [0.5, 600],
    [1.5, 1000],
  ]);
  const tail = ok(timeEdit(parseTsx(SOURCE), { edit: 'trim', elements: ['card'], edge: 'tail', by: -1 }));
  assert.deepEqual(win(tail, 'card'), { start: 1, end: 2, parentStart: 0 });
  const r = timeEdit(parseTsx(SOURCE), { edit: 'trim', elements: ['card'], edge: 'tail', by: -2 });
  assert.ok(!r.ok && /less than a frame/.test(r.why));
});

test('a cut makes two elements that play as the one did', () => {
  const t = ok(timeEdit(parseTsx(SOURCE), { edit: 'split', element: 'clip', at: 1.5 }));
  assert.deepEqual(
    t.root[0]!.children.map((c) => c.id),
    ['card', 'clip@time', 'clip-2@time'],
  );
  assert.deepEqual(win(t, 'clip'), { start: 0.5, end: 1.5, parentStart: 0.5 });
  assert.deepEqual(win(t, 'clip-2'), { start: 1.5, end: 3.5, parentStart: 1.5 });
  assert.equal(el(t, 'clip-2').el.attrs.offset, '{3}');
  const k = ok(timeEdit(parseTsx(SOURCE), { edit: 'split', element: 'card', at: 2 }));
  // what the second half holds has its keyframes a second earlier on its clock, so it stays at its time
  assert.equal(el(k, 'film/card-2/plate').el.attrs.start, undefined);
  assert.deepEqual(stops(k, 'film/card-2/plate', 'x'), [
    [-1, 200],
    [0, 600],
    [1, 1000],
  ]);
  for (const at of [0.5, 3.5, 3.49]) assert.ok(!timeEdit(parseTsx(SOURCE), { edit: 'split', element: 'clip', at }).ok, `at ${at}`);
});

test('keyframes moved, eased and removed; refused onto another or down to none', () => {
  const src = parseTsx(SOURCE);
  const moved = ok(timeEdit(src, { edit: 'keys', element: 'plate', attr: 'x', at: [1], move: 0.25 }));
  assert.deepEqual(stops(moved, 'plate', 'x'), [
    [0, 200],
    [1.25, 600],
    [2, 1000],
  ]);
  const eased = ok(timeEdit(src, { edit: 'keys', element: 'plate', attr: 'x', at: [1, 2], ease: [0.2, 0, 0, 1] }));
  assert.match(el(eased, 'plate').el.attrs.x!, /value: 600, ease: \[0\.2, 0, 0, 1\] \}, \{ at: 2, value: 1000, ease: \[0\.2, 0, 0, 1\]/);
  const removed = ok(timeEdit(src, { edit: 'keys', element: 'plate', attr: 'x', at: [0, 2], remove: true }));
  assert.deepEqual(stops(removed, 'plate', 'x'), [[1, 600]]);
  for (const bad of [
    { at: [1], move: 1 },
    { at: [0, 1, 2], remove: true },
    { at: [0.5], remove: true },
    { at: [1], move: 1, remove: true },
  ])
    assert.ok(!timeEdit(src, { edit: 'keys', element: 'plate', attr: 'x', ...bad }).ok, JSON.stringify(bad));
  assert.ok(!timeEdit(src, { edit: 'keys', element: 'plate', attr: 'y', at: [0], remove: true }).ok);
});

test('the timeline operations change a TSX composition and answer as on any other', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, SOURCE);
  const ctx = createContext(dir);
  const run = (name: string, i: Record<string, unknown>) => registry.run(name, { composition: 'film', ...i }, ctx);
  assert.deepEqual(await run('move_elements', { elements: ['card'], by: 15 }), { elements: [{ element: 'card', start: 1.5, end: 3.5 }] });
  assert.deepEqual(await run('trim_elements', { elements: ['clip'], edge: 'tail', to: 3 }), { elements: [{ element: 'clip', start: 0.5, end: 3, in: 2 }] });
  assert.deepEqual(await run('split_element', { element: 'clip', at: '30f' }), {
    elements: [
      { element: 'clip', start: 0.5, end: 1, in: 2 },
      { element: 'clip-2', start: 1, end: 3, in: 2.5 },
    ],
    added: 'clip-2',
  });
  assert.deepEqual(await run('move_keyframes', { keys: [{ element: 'plate', value: 'x', t: 2 }], by: 3 }), { keys: 1 });
  assert.deepEqual(await run('ease_keyframes', { keys: [{ element: 'plate', value: 'x', t: 1 }], ease: 'linear' }), { keys: 1 });
  assert.deepEqual(await run('delete_keyframes', { keys: [{ element: 'plate', value: 'x', t: 0 }] }), { keys: 1 });
  assert.deepEqual(await run('delete_elements', { elements: ['clip-2'] }), { elements: ['clip-2'] });
  const after = parseTsx(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(stops(after, 'plate', 'x'), [
    [1, 600],
    [2.1, 1000],
  ]);
  assert.equal(after.root[0]!.children.map((c) => c.id).join(), 'card,clip@time');
  const before = fs.readFileSync(file, 'utf8');
  await assert.rejects(run('move_elements', { elements: ['clip'], by: 30, track: 'v1' }), /track compositions/);
  await assert.rejects(run('trim_elements', { elements: ['clip'], edge: 'tail', by: -60 }), /less than a frame/);
  assert.equal(fs.readFileSync(file, 'utf8'), before, 'a refusal writes nothing');
  // each change is one step of the history: undo puts the element back
  await registry.run('undo', {}, ctx);
  assert.equal(
    parseTsx(fs.readFileSync(file, 'utf8'))
      .root[0]!.children.map((c) => c.id)
      .join(),
    'card,clip@time,clip-2@time',
  );
});
