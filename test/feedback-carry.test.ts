// Feedback carried by the edits that change what it is about (docs/decisions/feedback.md §4, §13): a deleted element is
// marked removed and the feedback keeps its moment; moved keyframes, a split, a head trim, a nest and a renamed home
// rewrite the targets in the same change; undo and redo take the rewrite back and forth with the change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { Library } from '../ops/library.ts';
import type { Target, FeedbackTime } from '../core/feedback-targets.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const lib = () => new Library(ctx.project);

let made = 0;
/** A fresh composition: `a` a dot moving on x from 1 s (keyframes at 0 and 4 on its clock), `b` a text all along. */
async function comp() {
  const name = `c${++made}`;
  await run('put_composition', {
    name,
    composition: {
      version: 2,
      meta: { width: 96, height: 64, fps: 10, duration: 10 },
      elements: [
        {
          id: 'a',
          type: 'shape',
          start: 1,
          end: 7,
          props: { x: 10, y: 32, w: 10, h: 10, fill: '#f00' },
          anim: [{ prop: 'x', at: 0, from: 10, to: 80, dur: 4 }],
        },
        { id: 'b', type: 'text', start: 0, end: 10, props: { text: 'hi' } },
      ],
    },
  });
  return name;
}
/** Feedback on `composition` with these targets and time. */
async function note(composition: string, targets: Target[], time: FeedbackTime, t: number) {
  const n = await run('add_note', { composition, t, text: '看这里' });
  const e = lib().example(n.id);
  lib().save({ ...e, targets, time, t });
  return n.id as string;
}
/** The composition written again with this element in it (an edit outside the timeline's ops, as an agent may make). */
async function readd(composition: string, el: object) {
  const doc = ctx.project.get('compositions', composition) as { elements: object[] };
  await run('put_composition', { name: composition, composition: { ...doc, elements: [...doc.elements, el] } });
}
const stored = (id: string) => lib().example(id);
const listed = async (composition: string, id: string) => (await run('list_notes', { composition })).find((n: any) => n.id === id);

test('a deleted element is marked removed and the feedback keeps its moment; undo takes the mark back, redo puts it back', async () => {
  const c = await comp();
  const id = await note(c, [{ element: `${c}/a`, kind: 'shape' }], { from: 0, offset: 1.5 }, 0);
  assert.equal((await listed(c, id)).placed.t, 2.5);
  await run('delete_elements', { composition: c, elements: ['a'] });
  assert.deepEqual(stored(id).targets, [{ element: `${c}/a`, kind: 'shape', removed: true }]);
  assert.equal(stored(id).t, 2.5, 'stays where it was');
  assert.equal((await listed(c, id)).placed.lapsed, true);
  await run('undo', {});
  assert.deepEqual(stored(id).targets, [{ element: `${c}/a`, kind: 'shape' }]);
  const back = await listed(c, id);
  assert.equal(back.placed.lapsed, false);
  assert.equal(back.placed.targets[0].rebuilt, undefined, 'undone is not rebuilt');
  await run('redo', {});
  assert.deepEqual(stored(id).targets, [{ element: `${c}/a`, kind: 'shape', removed: true }]);
});

test('made again at its path, of the same kind, it is rebuilt; of another kind it stays gone', async () => {
  const c = await comp();
  const id = await note(c, [{ element: `${c}/a`, kind: 'shape' }], { from: 0, offset: 1 }, 0);
  await run('delete_elements', { composition: c, elements: ['a'] });
  await readd(c, { id: 'a', type: 'shape', start: 2, end: 6, props: { x: 0, y: 0, w: 4, h: 4, fill: '#000' } });
  const n = await listed(c, id);
  assert.equal(n.placed.targets[0].rebuilt, true);
  assert.equal(n.placed.t, 3);
  const d = await comp();
  const other = await note(d, [{ element: `${d}/a`, kind: 'shape' }], { from: 0, offset: 1 }, 0);
  await run('delete_elements', { composition: d, elements: ['a'] });
  await readd(d, { id: 'a', type: 'text', start: 2, end: 6, props: { text: 'a' } });
  assert.equal((await listed(d, other)).placed.lapsed, true);
  // a person opened it: the mark goes, and only on what is there again
  await run('seen_rebuilt', { composition: c, id });
  assert.deepEqual(stored(id).targets, [{ element: `${c}/a`, kind: 'shape' }]);
  assert.equal((await listed(c, id)).placed.targets[0].rebuilt, undefined);
  await run('seen_rebuilt', { composition: d, id: other });
  assert.deepEqual(stored(other).targets, [{ element: `${d}/a`, kind: 'shape', removed: true }], 'of another kind it stays as it was');
});

test('moved keyframes carry their feedback; undo moves it back', async () => {
  const c = await comp();
  const id = await note(c, [{ keys: `${c}/a`, value: 'x', at: [4] }], { from: 0 }, 0);
  assert.equal((await listed(c, id)).placed.t, 5);
  await run('move_keyframes', { composition: c, keys: [{ element: 'a', value: 'x', t: 4 }], by: 10 });
  assert.deepEqual((stored(id).targets![0] as { at: number[] }).at, [5]);
  assert.equal((await listed(c, id)).placed.t, 6);
  await run('undo', {});
  assert.deepEqual((stored(id).targets![0] as { at: number[] }).at, [4]);
  assert.equal((await listed(c, id)).placed.t, 5);
});

test('split: feedback goes to the part its moment falls in, a stretch over the cut to both, keyframes with their side', async () => {
  const c = await comp();
  const late = await note(c, [{ element: `${c}/a`, kind: 'shape' }], { from: 0, offset: 4 }, 0);
  const over = await note(c, [{ element: `${c}/a`, kind: 'shape' }], { from: 0, offset: 1, length: 3 }, 0);
  const keys = await note(c, [{ keys: `${c}/a`, value: 'x', at: [0, 4] }], { from: 0 }, 0);
  const r = await run('split_element', { composition: c, element: 'a', at: 3 });
  assert.equal(r.added, 'a-2');
  assert.deepEqual(stored(late).targets, [{ element: `${c}/a-2`, kind: 'shape' }]);
  assert.equal((await listed(c, late)).placed.t, 5, 'the same moment');
  assert.deepEqual(stored(over).targets, [
    { element: `${c}/a`, kind: 'shape' },
    { element: `${c}/a-2`, kind: 'shape' },
  ]);
  assert.deepEqual((await listed(c, over)).placed, { t: 2, to: 5, targets: (await listed(c, over)).placed.targets, lapsed: false });
  assert.deepEqual(stored(keys).targets, [
    { keys: `${c}/a`, value: 'x', at: [0] },
    { keys: `${c}/a-2`, value: 'x', at: [2] },
  ]);
  await run('undo', {});
  assert.deepEqual(stored(late).targets, [{ element: `${c}/a`, kind: 'shape' }]);
});

test('a head trim keeps keyframes’ feedback on them and an element’s on the same moment', async () => {
  const c = await comp();
  const keys = await note(c, [{ keys: `${c}/a`, value: 'x', at: [4] }], { from: 0 }, 0);
  const on = await note(c, [{ element: `${c}/a`, kind: 'shape' }], { from: 0, offset: 3 }, 0);
  await run('trim_elements', { composition: c, elements: ['a'], edge: 'head', by: 1 });
  assert.deepEqual((stored(keys).targets![0] as { at: number[] }).at, [3]);
  assert.equal((await listed(c, keys)).placed.t, 5);
  assert.equal((await listed(c, on)).placed.t, 4);
});

test('nested: the path goes through the new composition element and the moment stays', async () => {
  const c = await comp();
  const id = await note(c, [{ element: `${c}/a`, kind: 'shape' }], { from: 0, offset: 1.5 }, 0);
  await run('nest_elements', { composition: c, elements: ['a'], name: `${c}in` });
  assert.deepEqual(stored(id).targets, [{ element: `${c}/${c}in/a`, kind: 'shape' }]);
  const n = await listed(c, id);
  assert.equal(n.placed.lapsed, false);
  assert.equal(n.placed.t, 2.5);
});

test('the home renamed: paths start at its new name; undo takes them back', async () => {
  const c = await comp();
  const id = await note(c, [{ element: `${c}/b`, kind: 'text' }], { from: 0, offset: 2 }, 0);
  await run('rename', { kind: 'composition', from: c, to: `${c}x` });
  assert.equal(stored(id).composition, `${c}x`);
  assert.deepEqual(stored(id).targets, [{ element: `${c}x/b`, kind: 'text' }]);
  assert.equal((await listed(`${c}x`, id)).placed.t, 2);
  await run('undo', {});
  assert.equal(stored(id).composition, c);
  assert.deepEqual(stored(id).targets, [{ element: `${c}/b`, kind: 'text' }]);
});

test('feedback written on picked keyframes points at them and follows them', async () => {
  const c = await comp();
  const n = await run('add_note', { composition: c, t: 5, text: '这一下太急', keys: [{ element: 'a', value: 'x', t: 4 }] });
  assert.deepEqual(stored(n.id).targets, [{ keys: `${c}/a`, value: 'x', at: [4] }]);
  assert.deepEqual(stored(n.id).time, { from: 0 });
  assert.equal((await listed(c, n.id)).placed.t, 5);
  await run('move_keyframes', { composition: c, keys: [{ element: 'a', value: 'x', t: 4 }], by: 10 });
  assert.equal((await listed(c, n.id)).placed.t, 6);
});

test('an agent writes feedback with targets and time; a target that names nothing or another composition is refused', async () => {
  const c = await comp();
  const n = await run('add_note', {
    composition: c,
    t: 0,
    text: '标题和点一起看',
    targets: [{ element: `${c}/b`, kind: 'text' }, { keys: `${c}/a`, value: 'x', at: [4] }, { region: { x: 0, y: 0, w: 10, h: 10 } }],
    time: { from: 1 },
  });
  const l = await listed(c, n.id);
  // the time follows the keyframe at 4 s on a's clock, which starts at 1 s
  assert.equal(l.placed.t, 5);
  assert.deepEqual(
    l.placed.targets.map((x: any) => Object.keys(x.target)[0]),
    ['element', 'keys', 'region'],
  );
  await assert.rejects(run('add_note', { composition: c, t: 0, text: 'x', targets: [{ element: 'other/b' }] }), /not a path in/);
  await assert.rejects(run('add_note', { composition: c, t: 0, text: 'x', targets: [{}] }), /names nothing/);
  await assert.rejects(
    run('add_note', { composition: c, t: 0, text: 'x', targets: [{ region: { x: 0, y: 0, w: 1, h: 1 } }], time: { from: 0 } }),
    /time\.from/,
  );
});
