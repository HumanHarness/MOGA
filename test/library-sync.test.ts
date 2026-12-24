// The library on two devices at once (#1812, docs/decisions/sync.md#index-files), through the real operations: each
// device's folder, file and filing is still there on both once they meet, whichever reaches the room first.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { filed, folderOf, folders, tagged } from '../ops/organize.ts';
import { mediaTable } from '../ops/media-ids.ts';
import { member, ready, until } from './collaboration-member.ts';
import { memoryRoom, virtualClock } from './live-room.ts';

virtualClock();

type Member = ReturnType<typeof member>;
type Do = (m: Member) => Promise<unknown>;
const png = (n: number) => Buffer.from(`not read as a picture ${n}`).toString('base64');

/** Two copies of one project after `before`, each running its operation before it hears of the other's. */
async function race(t: TestContext, reverse: boolean, before: Do | undefined, one: Do, two: Do) {
  const room = memoryRoom('owner', undefined, 'org_team');
  const a = member(t, room, 'A', true);
  await ready(room, [a], 1);
  if (before) {
    await before(a);
    await ready(room, [a], 2);
  }
  const b = member(t, room, 'B');
  await ready(room, [a, b], room.saved.rev);
  for (const m of [a, b]) m.hold(true);
  await Promise.all([one(a), two(b)]);
  await until([a, b], () => a.up.length > 0 && b.up.length > 0);
  const rev = room.saved.rev;
  for (const m of reverse ? [b, a] : [a, b]) for (const send of m.up.splice(0)) send();
  for (const m of [a, b]) m.hold(false);
  await ready(room, [a, b], rev + 2);
  const cold = member(t, room, 'C');
  await ready(room, [a, b, cold], room.saved.rev);
  return [a, b, cold].map((m) => m.ctx.project);
}

for (const reverse of [false, true]) {
  const first = `${reverse ? 'B' : 'A'} first`;

  test(`the first file each device brings in keeps its id and its 反馈 folder, ${first}`, async (t) => {
    const bring = (name: string, n: number, folder: string) => (m: Member) => m.run('import_file', { name, data: png(n), folder });
    const all = await race(t, reverse, undefined, bring('a.glb', 1, '反馈'), bring('b.glb', 2, '反馈'));
    for (const p of all) {
      assert.deepEqual(
        Object.values(mediaTable(p.dir))
          .map((e) => e.path)
          .sort(),
        ['media/a.glb', 'media/b.glb'],
      );
      assert.deepEqual(folders(p), ['反馈'], 'one feedback folder, not two');
      assert.deepEqual(filed(p), { 'media:media/a.glb': '反馈', 'media:media/b.glb': '反馈' });
    }
  });

  test(`folders made on both devices are both there, ${first}`, async (t) => {
    const make = (folder: string) => (m: Member) => m.run('make_folder', { folder });
    for (const p of await race(t, reverse, make('旧'), make('片头/卡片'), make('片尾')))
      assert.deepEqual([...folders(p)].sort(), ['旧', '片头', '片头/卡片', '片尾'].sort());
  });

  test(`an item filed in a folder the other device removes or renames keeps its place, ${first}`, async (t) => {
    const before: Do = (m) => m.run('make_folder', { folder: '反馈' });
    const file: Do = (m) => m.run('move_to_folder', { folder: '反馈', items: [{ kind: 'composition', name: 'main' }] });
    for (const other of [(m: Member) => m.run('remove_folder', { folder: '反馈' }), (m: Member) => m.run('rename_folder', { folder: '反馈', to: '意见' })])
      for (const p of await race(t, reverse, before, file, other)) {
        assert.equal(folderOf(p, { kind: 'composition', name: 'main' }), '反馈');
        assert.ok(folders(p).includes('反馈'), 'the folder it is filed in is listed');
      }
  });

  test(`the last tag taken off one item leaves the one put on another, ${first}`, async (t) => {
    const items = (name: string) => [{ kind: 'composition', name }];
    const before: Do = (m) => m.run('tag', { items: items('main'), add: ['old'] });
    const off: Do = (m) => m.run('tag', { items: items('main'), remove: ['old'] });
    const on: Do = (m) => m.run('tag', { items: items('other'), add: ['new'] });
    for (const p of await race(t, reverse, before, off, on)) assert.deepEqual(tagged(p), { 'composition:other': ['new'] });
  });
}
