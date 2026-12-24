// A media file moved while another device does something with it (docs/decisions/sync.md#same-path, #1802): one file for
// each id wherever it ends up, and the notes on it with it. Through the real operations and a cloud in memory;
// test/note-files-monkey.test.ts mixes them at random, formal/media-ids/TwoMoves.tla has every order of two moves.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { Library } from '../ops/library.ts';
import { mediaTable, pathOf } from '../ops/media-ids.ts';
import { filed, forgetGone, tagged } from '../ops/organize.ts';
import { member, memoryMedia, ready, until, type Member } from './collaboration-member.ts';
import { memoryRoom, settle, ticking, virtualClock } from './live-room.ts';

virtualClock();
type Room = ReturnType<typeof memoryRoom>;

const run = <T>(m: Member, op: string, args: Record<string, unknown>) => ticking(m.run(op, args) as Promise<T>);
const add = (m: Member, name: string, bytes: string, folder?: string) =>
  run<{ id: string; path: string }>(m, 'import_file', { name, data: Buffer.from(bytes).toString('base64'), ...(folder ? { folder } : {}) });
const move = (m: Member, id: string, to: string) => run(m, 'move_media', { media: `media:${id}`, to });
const note = (m: Member, on: string) => run<{ id: string }>(m, 'add_note', { on, text: '看这里' });
async function calm(room: Room, all: Member[]) {
  const quiet = () => all.every((m) => m.sync.state === 'live' && m.sync.status().rev === room.saved.rev && !m.sync.status().pending);
  await until(all, quiet);
  await settle();
  await Promise.all(all.map((m) => ticking(m.sync.idle())));
  await until(all, quiet);
}
/** Two devices of one project, both with logo.glb. */
async function two(t: TestContext) {
  const room = memoryRoom('owner', undefined, 'org_team');
  const media = memoryMedia();
  const a = member(t, room, 'A', true, { media });
  await ready(room, [a], 1);
  const b = member(t, room, 'B', false, { media });
  await ready(room, [a, b], 1);
  const { id } = await add(a, 'logo.glb', 'the logo', '反馈');
  await calm(room, [a, b]);
  await until([a, b], () => fs.existsSync(path.join(b.dir, 'media/logo.glb')));
  return { room, media, a, b, id };
}
/** The files under media/, and each id's. */
const files = (m: Member) => {
  const media = path.join(m.dir, 'media');
  return (fs.readdirSync(media, { recursive: true }) as string[])
    .map((f) => String(f).split(path.sep).join('/'))
    .filter((f) => fs.statSync(path.join(media, f)).isFile())
    .sort();
};
const at = (m: Member, id: string) => mediaTable(m.dir)[id]!.path;

for (const [first, second] of [
  ['A', 'B'],
  ['B', 'A'],
] as const)
  test(`a file two devices move at once is at one place, ${first} heard first`, async (t) => {
    const { room, a, b, id } = await two(t);
    const by = { A: a, B: b };
    for (const m of [a, b]) m.hold(true);
    await move(a, id, 'media/from-a/logo.glb');
    await move(b, id, 'media/from-b/logo.glb');
    by[first].hold(false);
    await until([a, b], () => room.saved.files['media/logo.glb'] === undefined);
    await settle();
    by[second].hold(false);
    await calm(room, [a, b]);
    const where = at(a, id);
    for (const m of [a, b]) {
      assert.equal(at(m, id), where, m.name);
      assert.deepEqual(files(m), [where.slice('media/'.length)], m.name);
      assert.equal(filed(m.ctx.project)[`media:${where}`], '反馈', m.name);
    }
  });

test('the same bytes brought in again where a file was stay when another device moves that file', async (t) => {
  const { room, a, b, id } = await two(t);
  b.sync.stop();
  await move(b, id, 'media/from-b/logo.glb');
  const again = await add(b, 'logo.glb', 'the logo');
  assert.notEqual(again.id, id);
  await move(a, id, 'media/from-a/logo.glb');
  await until([a], () => room.saved.files['media/logo.glb'] === undefined);
  b.restart();
  await calm(room, [a, b]);
  for (const m of [a, b]) for (const x of [id, again.id]) assert.equal(fs.readFileSync(path.join(m.dir, at(m, x)), 'utf8'), 'the logo', `${m.name}: ${x}`);
});

test('another file put where a file was moved away from keeps beside the one another device put there', async (t) => {
  const { room, a, b, id } = await two(t);
  b.hold(true);
  await move(b, id, 'media/from-b/logo.glb');
  const mine = await add(b, 'logo.glb', 'from B');
  await move(a, id, 'media/from-a/logo.glb');
  const theirs = await add(a, 'logo.glb', 'from A');
  await until([a, b], () => room.saved.files['media/from-a/logo.glb'] !== undefined);
  await calm(room, [a]);
  b.hold(false);
  await calm(room, [a, b]);
  for (const m of [a, b])
    for (const [x, bytes] of [
      [id, 'the logo'],
      [mine.id, 'from B'],
      [theirs.id, 'from A'],
    ] as const)
      assert.equal(fs.readFileSync(path.join(m.dir, at(m, x)), 'utf8'), bytes, `${m.name}: ${x}`);
});

test('a file replaced while another device moves it is replaced where it went, and what is at its old path stays', async (t) => {
  const { room, a, b, id } = await two(t);
  b.hold(true);
  fs.rmSync(path.join(b.dir, 'media/logo.glb'));
  assert.equal((await add(b, 'logo.glb', 'the new logo')).id, id);
  await move(a, id, 'media/clips/logo.glb');
  const other = await add(a, 'logo.glb', 'another file');
  await calm(room, [a]);
  b.hold(false);
  await calm(room, [a, b]);
  for (const m of [a, b]) {
    assert.equal(at(m, id), 'media/clips/logo.glb', m.name);
    assert.equal(fs.readFileSync(path.join(m.dir, 'media/clips/logo.glb'), 'utf8'), 'the new logo', m.name);
    assert.equal(fs.readFileSync(path.join(m.dir, at(m, other.id)), 'utf8'), 'another file', m.name);
  }
});

test('a file moved while another device replaces it is the new one where it went', async (t) => {
  const { room, a, b, id } = await two(t);
  a.hold(true);
  await move(a, id, 'media/clips/logo.glb');
  const other = await add(a, 'logo.glb', 'another file');
  await run(b, 'import_file', { name: 'logo.glb', data: Buffer.from('the new logo').toString('base64'), replace: true });
  await calm(room, [b]);
  a.hold(false);
  await calm(room, [a, b]);
  for (const m of [a, b]) {
    assert.equal(at(m, id), 'media/clips/logo.glb', m.name);
    assert.equal(fs.readFileSync(path.join(m.dir, 'media/clips/logo.glb'), 'utf8'), 'the new logo', m.name);
    assert.equal(fs.readFileSync(path.join(m.dir, at(m, other.id)), 'utf8'), 'another file', m.name);
  }
});

test('another file put where a file was moved away from has its name when nobody else put one there', async (t) => {
  const { room, a, b, id } = await two(t);
  b.sync.stop();
  await move(b, id, 'media/from-b/logo.glb');
  const mine = await add(b, 'logo.glb', 'from B');
  b.restart();
  await calm(room, [a, b]);
  for (const m of [a, b]) {
    assert.equal(at(m, mine.id), 'media/logo.glb', m.name);
    assert.deepEqual(files(m), ['from-b/logo.glb', 'logo.glb'], m.name);
    assert.equal(fs.readFileSync(path.join(m.dir, 'media/logo.glb'), 'utf8'), 'from B', m.name);
  }
});

test('a note made on a file while another device moves it is on the file where it went', async (t) => {
  const { room, a, b, id } = await two(t);
  const before = await note(a, 'media:media/logo.glb');
  await calm(room, [a, b]);
  b.hold(true);
  const during = await note(b, 'media:media/logo.glb');
  await move(a, id, 'media/clips/logo.glb');
  await calm(room, [a]);
  b.hold(false);
  await calm(room, [a, b]);
  for (const m of [a, b])
    for (const n of [before, during]) {
      const e = new Library(m.ctx.project).example(n.id);
      assert.equal(e.on, 'media:media/clips/logo.glb', m.name);
      assert.ok(!new Library(m.ctx.project).gone(e), m.name);
    }
});

test('a file removed as soon as it came is removed on every device', async (t) => {
  const { room, a, b } = await two(t);
  await add(a, 'late.glb', 'comes later');
  const late = path.join(b.dir, 'media/late.glb');
  let gone = false;
  await until([a, b], () => {
    if (!gone && fs.existsSync(late)) {
      fs.rmSync(late);
      gone = true;
    }
    return gone;
  });
  await until([a, b], () => room.saved.files['media/late.glb'] === undefined);
  await calm(room, [a, b]);
  assert.ok(!fs.existsSync(path.join(a.dir, 'media/late.glb')));
});

test('a file made and deleted before the room answered is deleted everywhere once the app starts again', async (t) => {
  const { room, a, b } = await two(t);
  a.hold(true);
  const made = await note(a, 'media:media/logo.glb');
  await settle();
  // the room takes it; its answer never comes
  for (const deliver of a.up.splice(0)) deliver();
  await until([a, b], () => room.saved.files[`library/examples/${made.id}.json`] !== undefined);
  await run(a, 'remove', { kind: 'example', id: made.id });
  await settle();
  a.restart();
  a.hold(false);
  await calm(room, [a, b]);
  for (const m of [a, b]) assert.ok(!fs.existsSync(path.join(m.dir, `library/examples/${made.id}.json`)), m.name);
});

test('a file deleted here is found again by its bytes only where no other id names them', async (t) => {
  const { a, id } = await two(t);
  await move(a, id, 'media/clips/logo.glb');
  const again = await add(a, 'logo.glb', 'the logo');
  fs.rmSync(path.join(a.dir, 'media/clips/logo.glb'));
  assert.equal(pathOf(a.dir, id), 'media/clips/logo.glb', 'the other file is not this one');
  assert.equal(pathOf(a.dir, again.id), 'media/logo.glb');
});

test("a file brought in under a deleted file's name takes its id, and is found when it is moved on disk", async (t) => {
  const { a, id } = await two(t);
  fs.rmSync(path.join(a.dir, 'media/logo.glb'));
  assert.equal((await add(a, 'logo.glb', 'another')).id, id);
  fs.mkdirSync(path.join(a.dir, 'media/clips'));
  fs.renameSync(path.join(a.dir, 'media/logo.glb'), path.join(a.dir, 'media/clips/logo.glb'));
  assert.equal(pathOf(a.dir, id), 'media/clips/logo.glb');
});

test("another file is brought in under a deleted file's name, on the device that deleted it and on another", async (t) => {
  const { room, a, b } = await two(t);
  fs.rmSync(path.join(a.dir, 'media/logo.glb'));
  a.sync.noteWrite(path.join(a.dir, 'media/logo.glb'));
  await until([a, b], () => room.saved.files['media/logo.glb'] === undefined);
  await calm(room, [a, b]);
  await add(b, 'logo.glb', 'another');
  await calm(room, [a, b]);
  for (const m of [a, b]) assert.equal(fs.readFileSync(path.join(m.dir, 'media/logo.glb'), 'utf8'), 'another', m.name);
});

test('a folder still being copied in stays on the device that copies it', async (t) => {
  const { room, a, b } = await two(t);
  const half = path.join(a.dir, 'media/robot.part-1/model.gltf');
  fs.mkdirSync(path.dirname(half), { recursive: true });
  fs.writeFileSync(half, 'half');
  a.sync.noteWrite(half);
  await add(a, 'next.glb', 'next');
  await calm(room, [a, b]);
  assert.deepEqual(files(b), ['logo.glb', 'next.glb']);
});

test('a file deleted on one device while another moves it and brings the same bytes in there again stays there', async (t) => {
  const { room, a, b, id } = await two(t);
  a.hold(true);
  b.hold(true);
  fs.rmSync(path.join(a.dir, 'media/logo.glb'));
  a.sync.noteWrite(path.join(a.dir, 'media/logo.glb'));
  await until([a], () => a.up.length > 0);
  await move(b, id, 'media/from-b/logo.glb');
  const again = await add(b, 'logo.glb', 'the logo');
  b.hold(false);
  await until([a, b], () => at(b, again.id) === 'media/logo.glb' && !b.sync.status().pending);
  await settle();
  a.hold(false);
  await calm(room, [a, b]);
  for (const m of [a, b]) {
    assert.deepEqual([at(m, id), at(m, again.id)], ['media/from-b/logo.glb', 'media/logo.glb'], m.name);
    assert.deepEqual(files(m), ['from-b/logo.glb', 'logo.glb'], m.name);
  }
});

test('files of one name brought in on three devices at once leave every id its file and its entry', async (t) => {
  const { room, media, a, b, id } = await two(t);
  const c = member(t, room, 'C', false, { media });
  await calm(room, [a, b, c]);
  fs.rmSync(path.join(a.dir, 'media/logo.glb'));
  a.sync.noteWrite(path.join(a.dir, 'media/logo.glb'));
  await calm(room, [a, b, c]);
  for (const m of [a, b, c]) m.hold(true);
  for (const m of [a, b, c]) {
    await add(m, 'logo.glb', `another logo, of ${m.name}`);
    await add(m, `${m.name}.glb`, `only of ${m.name}`);
  }
  await move(b, id, 'media/from-b/logo.glb');
  for (const m of [b, a, c]) m.hold(false);
  await calm(room, [a, b, c]);
  for (const m of [a, b, c]) {
    const table = mediaTable(m.dir);
    assert.ok(table[id], m.name);
    // found by its bytes where its entry names a place no device put it (sync.md#moved-files)
    for (const x of Object.keys(table)) assert.ok(fs.existsSync(path.join(m.dir, pathOf(m.dir, x)!)), `${m.name}: ${x}`);
    for (const x of ['A', 'B', 'C'])
      assert.ok(
        files(m).some((f) => fs.readFileSync(path.join(m.dir, 'media', f), 'utf8') === `another logo, of ${x}`),
        `${m.name}: ${x}'s`,
      );
    for (const name of ['A', 'B', 'C']) assert.ok(files(m).includes(`${name}.glb`), `${m.name}: ${name}.glb`);
  }
});

test('a file that came from another device and was moved here is not brought back by a restart', async (t) => {
  const { room, a, b, id } = await two(t);
  b.hold(true);
  await move(b, id, 'media/from-b/logo.glb');
  await until([b], () => b.up.length > 0);
  // the room has the move, and this copy quits before it hears so
  for (const send of b.up.splice(0)) send();
  await until([a], () => at(a, id) === 'media/from-b/logo.glb');
  b.restart();
  b.hold(false);
  await calm(room, [a, b]);
  for (const m of [a, b]) assert.deepEqual(files(m), ['from-b/logo.glb'], m.name);
});

test('moving a file another device has just deleted says so, and leaves no folder', async (t) => {
  const { a, id } = await two(t);
  fs.rmSync(path.join(a.dir, 'media/logo.glb'));
  await assert.rejects(move(a, id, 'media/new/logo.glb'), /is not on this device: it was deleted/);
  assert.equal(fs.existsSync(path.join(a.dir, 'media/new')), false);
});

for (const first of ['A', 'B'] as const)
  test(`a file filed and tagged while another device moves it is so where it went, ${first} heard first`, async (t) => {
    const { room, a, b, id } = await two(t);
    for (const m of [a, b]) m.hold(true);
    await move(a, id, 'media/from-a/logo.glb');
    const items = [{ kind: 'media', name: 'media/logo.glb' }];
    await run(b, 'move_to_folder', { folder: '品牌', items });
    await run(b, 'tag', { items, add: ['主标志'] });
    const [one, other] = first === 'A' ? [a, b] : [b, a];
    one.hold(false);
    await until([one], () => !one.sync.status().pending);
    await settle();
    other.hold(false);
    await calm(room, [a, b]);
    for (const m of [a, b]) {
      assert.deepEqual(filed(m.ctx.project), { 'media:media/from-a/logo.glb': '品牌' }, m.name);
      assert.deepEqual(tagged(m.ctx.project), { 'media:media/from-a/logo.glb': ['主标志'] }, m.name);
    }
  });

test('a file another device moved is not filed or tagged at the path it left', async (t) => {
  const { a, id } = await two(t);
  await move(a, id, 'media/away/logo.glb');
  const items = [{ kind: 'media', name: 'media/logo.glb' }];
  await assert.rejects(run(a, 'tag', { items, add: ['主标志'] }), /moved or deleted/);
  await assert.rejects(run(a, 'move_to_folder', { folder: '品牌', items }), /moved or deleted/);
  assert.deepEqual([filed(a.ctx.project), tagged(a.ctx.project)], [{ 'media:media/away/logo.glb': '反馈' }, {}]);
});

test('a file filed by its path before it had an id is filed by its id once the library is written', async (t) => {
  const { a, id } = await two(t);
  const folders = path.join(a.dir, 'library/folders.json');
  fs.writeFileSync(folders, JSON.stringify({ folders: ['旧'], items: { 'media:media/logo.glb': '旧' } }));
  assert.deepEqual(filed(a.ctx.project), { 'media:media/logo.glb': '旧' });
  await run(a, 'make_folder', { folder: '新' });
  assert.deepEqual(JSON.parse(fs.readFileSync(folders, 'utf8')).items, { [`media:${id}`]: '旧' });
});

test('a folder and tags that come before the file they are of are kept until it comes', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-filed-first-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'library'));
  const gone = 'media:media/gone.glb';
  fs.writeFileSync(
    path.join(dir, 'library/folders.json'),
    JSON.stringify({ folders: ['品牌'], items: { 'media:logo-04af': '品牌', [gone]: '品牌' }, tags: { 'media:logo-04af': ['主标志'], [gone]: ['旧'] } }),
  );
  forgetGone({ dir });
  fs.writeFileSync(path.join(dir, 'library/media.json'), JSON.stringify({ 'logo-04af': { path: 'media/logo.glb', bytes: 1, hash: 'x' } }));
  // what was kept by a path with no file is dropped: the next file there is another one
  assert.deepEqual(filed({ dir }), { 'media:media/logo.glb': '品牌' });
  assert.deepEqual(tagged({ dir }), { 'media:media/logo.glb': ['主标志'] });
});

test('the media table is read again when the file is replaced within a tick of the clock', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-table-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'library'));
  const table = path.join(dir, 'library/media.json');
  const when = new Date(1_700_000_000_000);
  const write = (f: string, name: string) => {
    fs.writeFileSync(f, JSON.stringify({ logo: { path: `media/${name}.png`, bytes: 1, hash: 'x' } }));
    fs.utimesSync(f, when, when);
  };
  write(table, 'a');
  assert.equal(mediaTable(dir).logo!.path, 'media/a.png');
  write(`${table}.next`, 'b');
  fs.renameSync(`${table}.next`, table);
  assert.equal(mediaTable(dir).logo!.path, 'media/b.png');
});
