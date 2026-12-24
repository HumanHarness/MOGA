import { schedules } from './collaboration-seeds.ts';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { formatFile } from '../core/sync-patch.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import type { Lint } from '../core/chat-rpc.ts';
import { file, member, ready, until } from './collaboration-member.ts';
import { memoryRoom, virtualClock } from './live-room.ts';

virtualClock();

const source = `export default (
  <Composition id="main" width={1280} height={720} fps={30} duration={3}>
    <Group id="left">
      <Rect id="box" w={60} h={100} x={0} />
      <Rect id="sibling" w={20} h={40} x={10} />
    </Group>
    <Group id="right">
      <Rect id="anchor" w={10} h={20} x={15} />
    </Group>
  </Composition>
);`;
const actions = {
  rename: { edit: 'rename', element: 'box', to: 'card' },
  move: { edit: 'move', element: 'box', to: 'right' },
  reorder: { edit: 'move', element: 'box', to: 'left', at: 1 },
  delete: { edit: 'delete', elements: ['box'] },
};
type Action = keyof typeof actions;
async function race(t: TestContext, kind: Action, peerFirst: boolean, value: number, random?: () => number) {
  const { room, a, b, both } = await stage(t);
  for (const p of both) p.hold(true);
  await a.run('edit_tsx', { path: file, edit: actions[kind] });
  await b.run('set_tsx_attrs', { path: file, sets: ['box', 'sibling'].map((element, i) => ({ element, attr: 'x', value: '{' + (value + i) + '}' })) });
  await until(both, () => both.every((p) => p.up.length === 1));
  const order = peerFirst ? [b, a] : both;
  const send = async () => {
    for (const p of order) {
      p.up.shift()!();
      if (random && random() < 0.5) await until(both, () => p.down.length > 0);
    }
    await until(both, () => both.every((p) => p.down.length === 2));
    while (both.some((p) => p.down.length)) {
      const available = both.filter((p) => p.down.length);
      available[random ? Math.floor(random() * available.length) : 0]!.down.shift()!();
    }
    for (const p of both) p.hold(false);
  };
  await send();
  await ready(room, both, 4);
  const text = formatFile(file, room.saved.files[file]);
  const tree = parseTsx(text);
  const expected = { left: [['sibling', value + 1]], right: [['anchor', 15]] };
  if (kind === 'move') expected.right.push(['box', value]);
  if (kind === 'rename') expected.left.unshift(['card', value]);
  if (kind === 'reorder') expected.left.push(['box', value]);
  const locations = Object.fromEntries(tree.root[0]!.children.map((group) => [group.id, group.children.map((x) => [x.id, Number(x.attrs.x!.slice(1, -1))])]));
  assert.deepEqual(
    room.applied.slice(2).map((m) => m.from?.device.id),
    order.map((m) => m.name),
  );
  assert.equal(b.sync.status().dropped, kind === 'delete' && !peerFirst ? 1 : undefined);
  assert.deepEqual(locations, expected);
  // The same shape and values survive restarting a writer and a new copy opening the room.
  a.restart();
  const cold = member(t, room, 'newcomer');
  const all = [...both, cold];
  await ready(room, all, 4);
  for (const m of all) assert.equal(fs.readFileSync(path.join(m.dir, file), 'utf8'), text);
  const lint = (await cold.run('lint', { composition: 'main' })) as Lint;
  assert.deepEqual(
    lint.issues.filter((i) => i.severity === 'error'),
    [],
  );
}
const kinds = Object.keys(actions) as Action[];
for (const kind of kinds)
  for (const peerFirst of [true, false])
    test(`TSX ${kind} with an attribute edit, ${peerFirst ? 'edit' : 'refactor'} first`, (t) => race(t, kind, peerFirst, 235));
schedules('TSX refactor with pending acknowledgements', async (_seed, random, t) => {
  const value = Math.floor(random() * 1000) + 55;
  const kind = kinds[Math.floor(random() * kinds.length)]!;
  await race(t, kind, random() < 0.5, value, random);
});
async function stage(t: TestContext, keep?: number) {
  const room = memoryRoom('owner', keep, 'org_team');
  const a = member(t, room, 'A', true);
  await ready(room, [a], 1);
  await a.run('put_composition', { name: 'main', tsx: source });
  await ready(room, [a], 2);
  const b = member(t, room, 'B');
  const both = [a, b];
  await ready(room, both, 2);
  return { room, a, b, both };
}

test('replacing a box with an identical sibling under a new id does not transfer a pending edit', async (t) => {
  const { room, a, b, both } = await stage(t);
  b.hold(true);
  await b.run('set_tsx_attr', { path: file, element: 'box', attr: 'x', value: '{888}' });
  await until(both, () => b.up.length === 1);
  await a.run('put_composition', { name: 'main', tsx: source.replace('id="box"', 'id="replacement"') });
  await ready(room, [a], 3);
  b.hold(false);
  await ready(room, both, 4);
  const tree = parseTsx(formatFile(file, room.saved.files[file]));
  const created = tree.root[0]!.children[0]!.children[0]!;
  assert.equal(created.id, 'replacement');
  assert.equal(created.attrs.x, '{0}');
  assert.equal(b.sync.status().dropped, 1);
});

test('a destination occupied before a rename lands leaves the original and the other addition intact', async (t) => {
  const { room, a, b, both } = await stage(t);
  a.hold(true);
  await a.run('edit_tsx', { path: file, edit: actions.rename });
  await until(both, () => a.up.length === 1);
  await b.run('edit_tsx', {
    path: file,
    edit: { edit: 'add', parent: 'left', element: { id: 'card', tag: 'Rect', attrs: { x: '{777}', w: '{25}', h: '{30}' } } },
  });
  await ready(room, [b], 3);
  a.hold(false);
  await ready(room, both, 4);
  const items = parseTsx(formatFile(file, room.saved.files[file])).root[0]!.children[0]!.children;
  assert.deepEqual(
    items.map((e) => [e.id, e.attrs.x]),
    [
      ['box', '{0}'],
      ['sibling', '{10}'],
      ['card', '{777}'],
    ],
  );
  assert.ok(a.sync.status().dropped);
});

test('a pending edit follows a chain of renames and moves when a writer reconnects before sending', async (t) => {
  const { room, a, b, both } = await stage(t);
  b.hold(true);
  await b.run('set_tsx_attr', { path: file, element: 'box', attr: 'x', value: '{345}' });
  await until(both, () => b.up.length === 1);
  await a.run('edit_tsx', { path: file, edit: actions.rename });
  await ready(room, [a], 3);
  await a.run('edit_tsx', { path: file, edit: { ...actions.move, element: 'card' } });
  await ready(room, [a], 4);
  b.restart();
  b.hold(false);
  await ready(room, both, 5);
  const items = parseTsx(formatFile(file, room.saved.files[file])).root[0]!.children[1]!.children;
  assert.deepEqual(
    items.map((e) => [e.id, e.attrs.x]),
    [
      ['anchor', '{15}'],
      ['card', '{345}'],
    ],
  );
  assert.equal(b.sync.status().dropped, undefined);
});
for (const reused of ['box', 'card'])
  test(`late edit after the ${reused === 'box' ? 'old' : 'new'} id has been reused`, async (t) => {
    const { room, a, b, both } = await stage(t);
    b.hold(true);
    await b.run('set_tsx_attr', { path: file, element: 'box', attr: 'x', value: '{345}' });
    await until(both, () => b.up.length === 1);
    await a.run('edit_tsx', { path: file, edit: actions.rename });
    await ready(room, [a], 3);
    let rev = 3;
    if (reused === 'card') {
      await a.run('edit_tsx', { path: file, edit: { edit: 'delete', elements: ['card'] } });
      await ready(room, [a], ++rev);
    }
    await a.run('edit_tsx', {
      path: file,
      edit: { edit: 'add', parent: 'left', element: { id: reused, tag: 'Rect', attrs: { x: '{777}', w: '{25}', h: '{30}' } } },
    });
    await ready(room, [a], ++rev);
    b.hold(false);
    await ready(room, both, ++rev);
    const items = parseTsx(formatFile(file, room.saved.files[file])).root[0]!.children[0]!.children;
    assert.equal(items.find((e) => e.id === reused)!.attrs.x, '{777}');
    if (reused === 'box') assert.equal(items.find((e) => e.id === 'card')!.attrs.x, '{345}');
    assert.equal(b.sync.status().dropped, reused === 'box' ? undefined : 1);
  });

for (const pending of ['rename', 'attribute'])
  for (const heard of [false, true])
    test(`pending ${pending} survives a restart ${heard ? 'after' : 'before'} a peer's edit arrives`, async (t) => {
      const { room, a, b, both } = await stage(t);
      const writer = pending === 'rename' ? a : b;
      const rename = () => a.run('edit_tsx', { path: file, edit: actions.rename });
      const attribute = () => b.run('set_tsx_attr', { path: file, element: 'box', attr: 'x', value: '{345}' });
      writer.hold(true);
      await (writer === a ? rename() : attribute());
      await until(both, () => writer.up.length === 1);
      await (writer === a ? attribute() : rename());
      await until(both, () => writer.down.length === 1);
      if (heard) {
        writer.down.shift()!();
        await ready(room, both, 3);
      }
      const verify = (text: string) => {
        const card = parseTsx(text).root[0]!.children[0]!.children[0]!;
        assert.deepEqual([card.id, card.attrs.x], ['card', '{345}']);
      };
      if (heard) verify(fs.readFileSync(path.join(writer.dir, file), 'utf8'));
      writer.restart();
      writer.hold(false);
      await ready(room, both, 4);
      verify(formatFile(file, room.saved.files[file]));
      for (const m of both) verify(fs.readFileSync(path.join(m.dir, file), 'utf8'));
      // the move retried in place: nothing of it dropped, and no file kept aside (ops/live-dropped.ts moved)
      assert.deepEqual([writer.sync.status().dropped, writer.sync.status().aside], [undefined, undefined]);
    });

test('a pending rename restored from a full state retains the latest attributes', async (t) => {
  const { room, a, b, both } = await stage(t, 1);
  a.hold(true);
  await a.run('edit_tsx', { path: file, edit: actions.rename });
  await until(both, () => a.up.length === 1);
  for (const x of [10, 20]) {
    await b.run('set_tsx_attr', { path: file, element: 'box', attr: 'x', value: '{' + x + '}' });
    await ready(room, [b], 2 + x / 10);
  }
  a.restart();
  a.hold(false);
  await ready(room, both, 5);
  assert.equal(room.joins.at(-1), 'state');
  const card = parseTsx(formatFile(file, room.saved.files[file])).root[0]!.children[0]!.children[0]!;
  assert.deepEqual([card.id, card.attrs.x], ['card', '{20}']);
});
