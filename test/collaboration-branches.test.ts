// #1622. Deliver the reply on a separate connection before its branch objects.
// Each author edits a different branch of the same composition on the same base.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { hash } from '../ops/branch-migrate.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { comparisonsOf, type ToolCall } from '../studio/features/call-touches.ts';
import { file, member, ready, until, type Member } from './collaboration-member.ts';
import { schedules } from './collaboration-seeds.ts';
import { memoryRoom, write } from './live-room.ts';

const names = ['A', 'B', 'C', 'D'];
const chat = 'cbranchpins';
const edit = async (m: Member, expected: string, x: number) => {
  const result = await m.run('set_branch_attr', { branch: m.name, expected, path: file, element: 'bar', attr: 'x', value: '{' + x + '}' });
  return (result as { head: string }).head;
};

schedules('four independent edits, early Chat comparison, reconnect and cold join', async (seed, random, t) => {
  // Small consecutive seeds share the high bits of the first draw.
  const index = (size: number) => Math.floor(random() * 65536) % size;
  const shuffle = <T>(values: T[]) => {
    const left = [...values];
    return values.map(() => left.splice(index(left.length), 1)[0]!);
  };
  const room = memoryRoom('owner', seed % 2 ? 1 : undefined, 'org_team');
  const reviewer = member(t, room, 'reviewer', true);
  await ready(room, [reviewer], 1);
  const original = fs.readFileSync(path.join(reviewer.dir, file), 'utf8');
  const base = ((await reviewer.run('snapshot', { name: 'Original' })) as { id: string }).id;
  for (const branch of names) {
    const rev = room.saved.rev;
    await reviewer.run('fork_branch', { branch, base });
    await ready(room, [reviewer], rev + 1);
  }
  const authors = names.map((name) => member(t, room, name));
  const viewer = member(t, room, 'viewer');
  const copies = [reviewer, viewer, ...authors];
  await ready(room, copies, room.saved.rev);
  for (const m of authors) m.hold(true);
  const versions = await Promise.all(authors.map((m, i) => edit(m, base, 100 + i)));
  assert.equal(new Set(versions).size, 4);
  await until(authors, () => authors.every((m) => m.up.length === 1));
  const compare = shuffle(authors).map((m) => ({ composition: 'main', branch: m.name, version: versions[authors.indexOf(m)]! }));
  const input = { compare, t: 1.5 };
  const delivery = shuffle(authors);
  const reconnect = 1 + index(3);
  t.diagnostic('reply ' + compare.map((p) => p.branch).join('') + ', delivery ' + delivery.map((m) => m.name).join('') + ', reconnect after ' + reconnect);
  const rev = room.saved.rev;
  const at = '2026-01-01T00:00:00.000Z';
  write(reviewer.sync, 'chats/' + chat + '.json', {
    id: chat,
    title: 'Four choices',
    engine: 'codex',
    createdAt: at,
    composition: 'main',
    messages: [{ id: 'mreview', role: 'agent', at, status: 'done', text: 'Compare', tools: [{ name: 'show_in_studio', input, ok: true, at: 0 }] }],
  });
  const replay = async (m: Member) => {
    const reply = (await m.run('get_chat', { id: chat })) as { messages: { tools: ToolCall[] }[] };
    const comparisons = comparisonsOf(reply.messages[0]!.tools);
    assert.deepEqual(comparisons, [input]);
    return m.run('show_in_studio', comparisons[0]!);
  };
  const show = (m: Member) => path.join(m.dir, 'out/show.json');
  const notReady = async () => {
    await assert.rejects(replay(viewer), /does not retain version/);
    assert.equal(fs.existsSync(show(viewer)), false);
  };
  await ready(room, [viewer, reviewer], rev + 1);
  await notReady();
  viewer.sync.stop();
  for (const [i, author] of delivery.entries()) {
    author.up.shift()!();
    await ready(room, [reviewer], rev + 2 + i);
    if (i + 1 === reconnect) viewer.restart();
    if (i + 1 >= reconnect) {
      await ready(room, [viewer], rev + 2 + i);
      if (i < 3) await notReady();
    }
  }
  for (const author of authors) author.hold(false);
  await ready(room, copies, rev + 5);

  const open = async (m: Member) => {
    await replay(m);
    const shown = JSON.parse(fs.readFileSync(show(m), 'utf8'));
    assert.deepEqual(shown.compare, compare);
    assert.equal(shown.t, 1.5);
  };
  await open(viewer);
  const next = await Promise.all(authors.map((m, i) => edit(m, versions[i]!, 200 + i)));
  await ready(room, copies, rev + 9);
  const cold = member(t, room, 'cold');
  await ready(room, [cold], rev + 9);
  for (const m of [viewer, cold]) {
    assert.equal(fs.readFileSync(path.join(m.dir, file), 'utf8'), original);
    await open(m);
    for (const { branch, version } of compare) {
      const pinned = (await m.run('read_branch', { branch, version, path: file })) as { version: string; head: string; files: Record<string, string> };
      const i = names.indexOf(branch);
      assert.equal(pinned.version, version);
      assert.equal(pinned.head, next[i]);
      const bar = parseTsx(pinned.files[file]!).root[0]!.children[0]!.children.find((e) => e.id === 'bar');
      assert.equal(bar?.attrs.x, '{' + (100 + i) + '}');
    }
  }
  // Even with every current head available, a damaged pin must not open
  // the wrong version or overwrite the last valid Studio request.
  cold.sync.stop();
  const pin = compare[index(compare.length)]!;
  const read = (await cold.run('read_branch', { branch: pin.branch, version: pin.version, path: file })) as { files: Record<string, string> };
  const object = path.join(cold.dir, '.branches', 'objects', hash(read.files[file]!) + '.txt');
  const previous = fs.readFileSync(show(cold), 'utf8');
  fs.unlinkSync(object);
  await assert.rejects(replay(cold), /Missing branch object/);
  assert.equal(fs.readFileSync(show(cold), 'utf8'), previous);
  fs.writeFileSync(object, read.files[file]!);
  await open(cold);
});

test('a batch can take several clock intervals, but a missing revision still times out', async (t) => {
  const room = memoryRoom();
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const batch = ready(room, [], 4);
  for (let rev = 1; rev <= 4; rev++) {
    room.saved.rev = rev;
    t.mock.timers.tick(2000);
    await new Promise((resolve) => setImmediate(resolve));
  }
  await batch;
  const stalled = assert.rejects(ready(room, [], 5), assert.AssertionError);
  t.mock.timers.tick(5001);
  await stalled;
  await assert.rejects(ready(room, [], 3), /every logical write was accepted once/);
});
