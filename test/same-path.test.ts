// Two devices put different files at one path before either hears of the other's (docs/decisions/sync.md, media case
// 13, #1812): both files stay, the one the room hears of second under a free name, and each id, folder and tag keeps
// naming the file it was given to. Through the real operations, with the bytes going through a cloud in memory.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { placed } from '../core/sync-beside.ts';
import type { Change } from '../core/sync-patch.ts';
import { filed, tagged } from '../ops/organize.ts';
import { mediaTable } from '../ops/media-ids.ts';
import { member, memoryMedia, ready, until, type Member } from './collaboration-member.ts';
import { memoryRoom, settle, ticking, virtualClock } from './live-room.ts';

virtualClock();
type Room = ReturnType<typeof memoryRoom>;

async function two(t: TestContext) {
  const room = memoryRoom('owner', undefined, 'org_team');
  const media = memoryMedia();
  const a = member(t, room, 'A', true, { media });
  await ready(room, [a], 1);
  const b = member(t, room, 'B', false, { media });
  await ready(room, [a, b], 1);
  return { room, media, a, b };
}
const add = (m: Member, name: string, bytes: string, folder?: string) =>
  ticking(m.run('import_file', { name, data: Buffer.from(bytes).toString('base64'), ...(folder ? { folder } : {}) }) as Promise<{ id: string; path: string }>);
/** Every copy has settled, with nothing of its own to send and no file on its way. */
async function calm(room: Room, all: Member[]) {
  await until(all, () => all.every((m) => m.sync.state === 'live' && m.sync.status().rev === room.saved.rev && !m.sync.status().pending));
  await settle();
  await Promise.all(all.map((m) => ticking(m.sync.idle())));
  await until(all, () => all.every((m) => m.sync.status().rev === room.saved.rev && !m.sync.status().pending));
}
const text = (m: Member, id: string) => fs.readFileSync(path.join(m.dir, mediaTable(m.dir)[id]!.path), 'utf8');
const listed = (m: Member) => (fs.readdirSync(path.join(m.dir, 'media'), { recursive: true }) as string[]).map(String).sort();

for (const first of ['A', 'B'] as const) {
  const order = (a: Member, b: Member) => (first === 'A' ? [a, b] : [b, a]) as [Member, Member];

  test(`two files of one name brought in at once are both kept, ${first} heard first`, async (t) => {
    const { room, a, b } = await two(t);
    const [x, y] = order(a, b);
    a.hold(true);
    b.hold(true);
    const mine = await add(a, 'logo.png', 'from A', '反馈');
    const theirs = await add(b, 'logo.png', 'from B', '品牌');
    await ticking(b.run('tag', { items: [{ kind: 'media', name: theirs.path }], add: ['主标志'] }) as Promise<unknown>);
    x.hold(false);
    await until([a, b], () => room.saved.rev > 1);
    await settle();
    y.hold(false);
    await calm(room, [a, b]);
    for (const m of [a, b]) {
      assert.equal(text(m, mine.id), 'from A', `${m.name}: A's id is A's file`);
      assert.equal(text(m, theirs.id), 'from B', `${m.name}: B's id is B's file`);
      const at = (id: string) => 'media:' + mediaTable(m.dir)[id]!.path;
      assert.equal(filed(m.ctx.project)[at(mine.id)], '反馈', m.name);
      assert.equal(filed(m.ctx.project)[at(theirs.id)], '品牌', m.name);
      assert.deepEqual(tagged(m.ctx.project)[at(theirs.id)], ['主标志'], m.name);
      assert.equal(tagged(m.ctx.project)[at(mine.id)], undefined, m.name);
      assert.equal(m.sync.status().dropped, undefined, m.name);
    }
    assert.deepEqual(listed(a), listed(b));
    assert.equal(mediaTable(a.dir)[(first === 'A' ? mine : theirs).id]!.path, 'media/logo.png', 'the one heard first keeps its name');
  });

  test(`two folders of one name brought in at once stay whole, ${first} heard first`, async (t) => {
    const { room, a, b } = await two(t);
    const [x, y] = order(a, b);
    const folder = (who: string) => {
      const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-same-')), 'robot');
      t.after(() => fs.rmSync(path.dirname(dir), { recursive: true, force: true }));
      fs.mkdirSync(path.join(dir, 'textures'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'model.gltf'), `model ${who}`);
      fs.writeFileSync(path.join(dir, 'textures/skin.png'), `skin ${who}`);
      fs.writeFileSync(path.join(dir, `only-${who}.txt`), who);
      return dir;
    };
    a.hold(true);
    b.hold(true);
    const mine = (await ticking(a.run('import_file', { path: folder('A') }) as Promise<unknown>)) as { id: string };
    const theirs = (await ticking(b.run('import_file', { path: folder('B') }) as Promise<unknown>)) as { id: string };
    x.hold(false);
    await until([a, b], () => room.saved.rev > 1);
    await settle();
    y.hold(false);
    await calm(room, [a, b]);
    for (const m of [a, b])
      for (const [id, who, other] of [
        [mine.id, 'A', 'B'],
        [theirs.id, 'B', 'A'],
      ] as const) {
        assert.equal(text(m, id), `model ${who}`, `${m.name}: ${who}'s model`);
        const dir = path.dirname(path.join(m.dir, mediaTable(m.dir)[id]!.path));
        assert.equal(fs.readFileSync(path.join(dir, 'textures/skin.png'), 'utf8'), `skin ${who}`, `${m.name}: the model's own texture beside it`);
        assert.ok(!fs.existsSync(path.join(dir, `only-${other}.txt`)), `${m.name}: none of the other's files in ${who}'s folder`);
      }
    assert.deepEqual(listed(a), listed(b));
  });
}

test('one file brought in on both devices at once stays one file', async (t) => {
  const { room, a, b } = await two(t);
  a.hold(true);
  b.hold(true);
  const mine = await add(a, 'logo.png', 'the same');
  const theirs = await add(b, 'logo.png', 'the same');
  assert.equal(mine.id, theirs.id);
  a.hold(false);
  b.hold(false);
  await calm(room, [a, b]);
  for (const m of [a, b]) assert.deepEqual(listed(m), ['logo.png'], m.name);
});

test('a file brought in while away keeps beside the one another device put at its path meanwhile', async (t) => {
  const { room, media, a, b } = await two(t);
  b.sync.stop();
  const mine = await add(b, 'logo.png', 'from B');
  const theirs = await add(a, 'logo.png', 'from A');
  await until([a], () => room.saved.rev > 1);
  b.restart();
  await calm(room, [a, b]);
  for (const m of [a, b]) {
    assert.equal(text(m, theirs.id), 'from A', m.name);
    assert.equal(text(m, mine.id), 'from B', m.name);
  }
  assert.ok(media.sent.length <= 2, 'neither file goes up twice');
});

test("a file brought in where another device's is still on its way is not taken for that one", async (t) => {
  const { room, media, a, b } = await two(t);
  let sent = () => {};
  media.slow = new Promise((r) => (sent = r));
  const theirs = await add(a, 'logo.png', 'from A');
  await until([a, b], () => mediaTable(b.dir)[theirs.id] !== undefined);
  await assert.rejects(add(b, 'logo.png', 'from B'), /exists already/);
  const mine = await add(b, 'mark.png', 'from B');
  sent();
  await calm(room, [a, b]);
  for (const m of [a, b]) {
    assert.equal(text(m, theirs.id), 'from A', m.name);
    assert.equal(text(m, mine.id), 'from B', m.name);
  }
});

test('an upload goes on for the file under its new name when another device takes its path meanwhile', async (t) => {
  const { room, media, a, b } = await two(t);
  let sent = () => {};
  media.slow = new Promise((r) => (sent = r));
  // put there outside MOGA: no entry goes first, so only the bytes say it is there
  fs.mkdirSync(path.join(b.dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(b.dir, 'media/logo.png'), 'from B');
  b.sync.noteWrite(path.join(b.dir, 'media/logo.png'));
  await until([a, b], () => b.sync.status().state === 'live' && b.sync.status().pending !== undefined);
  await settle();
  media.slow = undefined;
  const theirs = await add(a, 'logo.png', 'from A');
  await until([a, b], () => room.saved.files['media/logo.png'] !== undefined);
  await settle();
  sent();
  await calm(room, [a, b]);
  for (const m of [a, b]) {
    assert.equal(text(m, theirs.id), 'from A', m.name);
    assert.deepEqual(listed(m), ['logo-2.png', 'logo.png'], m.name);
    assert.equal(fs.readFileSync(path.join(m.dir, 'media/logo-2.png'), 'utf8'), 'from B', m.name);
  }
});

test('a room takes a change whose hint is nonsense as if it had none', async () => {
  const bytes = (sha256: string) => ({ $bytes: { size: 1, sha256, chunks: [] } });
  const files = { 'media/a.png': bytes('sha256-a') };
  for (const fresh of [1, [1], ['media/'], ['../x'], ['moga.json'], {}]) {
    const change = { file: 'media/a.png', path: [], value: bytes('sha256-b') };
    assert.deepEqual(placed(files, [{ ...change, fresh } as unknown as Change]), [change], JSON.stringify(fresh));
  }
});

test('a file put over one both devices have replaces it, as before', async (t) => {
  const { room, a, b } = await two(t);
  await add(a, 'logo.png', 'old');
  await calm(room, [a, b]);
  a.hold(true);
  b.hold(true);
  for (const m of [a, b]) {
    fs.writeFileSync(path.join(m.dir, 'media/logo.png'), `new from ${m.name}`);
    m.sync.noteWrite(path.join(m.dir, 'media/logo.png'));
  }
  await settle();
  a.hold(false);
  await settle();
  b.hold(false);
  await calm(room, [a, b]);
  for (const m of [a, b]) {
    assert.deepEqual(listed(m), ['logo.png'], m.name);
    assert.equal(fs.readFileSync(path.join(m.dir, 'media/logo.png'), 'utf8'), 'new from B', m.name);
  }
});
