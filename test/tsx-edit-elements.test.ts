// edit_elements on a TSX composition (ops/registry/tsx-edit-elements.ts): props, keyframes, start and end on the
// composition's clock, order among siblings and the id, in one change; what only a JSON element has is refused and
// writes nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

const SOURCE = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={4}>
    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />
    <Group id="card" start={1} duration={2}>
      <Rect id="plate" w={200} h={100} x={[{ at: 0, value: 200 }, { at: 2, value: 1000 }]} y={200} fill="#6b4f8a" />
      <Text id="label" text="Hi" x={200} y={200} />
    </Group>
  </Composition>
);
`;

function project() {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, SOURCE);
  const ctx = createContext(dir);
  const root = () => parseTsx(fs.readFileSync(file, 'utf8')).root[0]!;
  const run = (i: Record<string, unknown>) => registry.run('edit_elements', { composition: 'film', ...i }, ctx);
  const op = (name: string, i: Record<string, unknown>) => registry.run(name, { composition: 'film', ...i }, ctx);
  return { file, root, run, op };
}

test('edit_elements writes props, keyframes and a window on the composition clock in one change', async () => {
  const { root, run } = project();
  await run({
    elements: [
      {
        element: 'plate',
        props: { fill: '#fff', w: null },
        keyframes: {
          opacity: [
            { t: 0.5, v: 1 },
            { t: 0, v: 0, ease: 'linear' },
          ],
        },
      },
      { element: 'label', start: 1.5, end: '75f' },
    ],
  });
  const [plate, label] = root().children[1]!.children;
  assert.equal(plate!.attrs.fill, '"#fff"');
  assert.equal(plate!.attrs.w, undefined);
  assert.equal(plate!.attrs.opacity, "{[{at: 0, value: 0, ease: 'linear'}, {at: 0.5, value: 1}]}");
  // a text has no time of its own: the group holding it for that starts 0.5 s into its parent's, for 1 s
  assert.deepEqual([label!.tag, label!.id, label!.attrs.start, label!.attrs.duration], ['Group', 'label@time', '{0.5}', '{1}']);
  assert.equal(label!.children[0]!.attrs.start, undefined);
  await run({ elements: [{ element: 'plate', keyframes: { x: null } }] });
  assert.equal(root().children[1]!.children[0]!.attrs.x, '{200}');
});

test('edit_elements orders siblings (the last drawn on top) and renames by id', async () => {
  const { root, run } = project();
  await run({ elements: [{ element: 'ground', order: 'front' }] });
  assert.deepEqual(
    root().children.map((c) => c.id),
    ['card', 'ground'],
  );
  await run({ elements: [{ element: 'label', order: 'back', name: 'caption' }] });
  assert.deepEqual(
    root().children[0]!.children.map((c) => c.id),
    ['caption', 'plate'],
  );
});

test('edit_elements refuses what only a JSON element has, and a window that ends first, writing nothing', async () => {
  const { file, run } = project();
  const before = fs.readFileSync(file, 'utf8');
  await assert.rejects(
    run({
      elements: [
        { element: 'plate', props: { fill: '#000' } },
        { element: 'label', into: 'x' },
      ],
    }),
    /into: not for a TSX/,
  );
  await assert.rejects(run({ elements: [{ element: 'label', start: 2, end: 1.5 }] }), /would end/);
  await assert.rejects(run({ script: 'void 0' }), /not yet/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('move_element, group_elements and ungroup_elements rearrange the tree; ungrouping carries the group time', async () => {
  const { root, op } = project();
  await op('move_element', { element: 'label', into: '' });
  assert.deepEqual(
    root().children.map((c) => c.id),
    ['ground', 'card', 'label'],
  );
  await op('move_element', { element: 'label', to: 'back' });
  assert.deepEqual(
    root().children.map((c) => c.id),
    ['label', 'ground', 'card'],
  );
  const g = (await op('group_elements', { elements: ['ground', 'label'] })) as { group: string };
  assert.deepEqual([g.group, root().children.map((c) => c.id)], ['group', ['group', 'card']]);
  assert.deepEqual(
    root().children[0]!.children.map((c) => c.id),
    ['label', 'ground'],
  );
  await op('ungroup_elements', { group: 'card' });
  const ids = root().children.map((c) => c.id);
  // a shape has no time of its own: a clock group carries the group's into it
  assert.deepEqual(ids, ['group', 'plate@time']);
  const clock = root().children[1]!;
  assert.deepEqual([clock.attrs.start, clock.attrs.duration, clock.children[0]!.id], ['{1}', '{2}', 'plate']);
  await assert.rejects(op('ungroup_elements', { group: 'plate' }), /not a <Group>/);
});

test('set_keyframe sets the keyframe of a prop at a moment from the element start', async () => {
  const { root, op } = project();
  await op('set_keyframe', { element: 'plate', prop: 'x', to: 600, at: '30f' });
  // the operation's default ease, a spring token, which the format takes
  assert.equal(
    root().children[1]!.children[0]!.attrs.x,
    "{[{at: 0, value: 200}, {at: 1, value: 600, ease: '{md.sys.motion.spring.standard.spatial.default}'}, {at: 2, value: 1000}]}",
  );
  await assert.rejects(op('set_keyframe', { element: 'plate', prop: 'x', to: 1, at: 0, index: 0 }), /segments/);
});

test('edit_elements aligns and distributes by the boxes on screen, a keyframed x moving every stop', async () => {
  const { root, run } = project();
  // at 1 s: plate is 200 wide at x 200 (left 100); label sits at 200
  await run({ t: 1, align: { elements: ['plate'], edge: 'left', to: 'frame' } });
  assert.equal(root().children[1]!.children[0]!.attrs.x, '{[{at: 0, value: 100}, {at: 2, value: 900}]}');
  await run({ t: 1, align: { elements: ['ground'], edge: 'top', to: 'frame' } });
  assert.equal(root().children[0]!.attrs.y, '{360}');
});
