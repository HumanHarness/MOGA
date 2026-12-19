// A live-synced file here that cannot be read now (docs/decisions/sync.md#unreadable, ops/live-unread.ts): bytes that
// arrive for it while another app holds it are kept and put in place once it can be read, never fetched again (a 2 GB
// video held for a while cost 2 GB every few seconds), and a file replaced by a folder of its name is a removal. Two
// copies joined by a room in memory, their media in a map.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isBytes, type Ask, type Files } from '../core/sync-patch.ts';
import { Fences } from '../ops/live-fence.ts';
import { LiveSync, type MediaMover } from '../ops/live-sync.ts';
import { Arrived, Unread } from '../ops/live-unread.ts';
import { busy, memoryRoom, project, tick } from './live-room.ts';

Unread.RETRY = 50;
const MEMORY = Arrived.MEMORY;
const X = 'media/clip.mp4';
const sha = (b: Uint8Array) => 'sha256-' + crypto.createHash('sha256').update(b).digest('hex');
/** The file's sha256 here, read as no stubbed app holds it (busy() refuses reads only). */
const shaHere = (dir: string, rel: string) => (fs.existsSync(path.join(dir, rel)) ? sha(fs.readFileSync(path.join(dir, rel), { flag: 'r+' })) : undefined);
const kept = (dir: string) => (fs.existsSync(path.join(dir, '.moga', 'arriving')) ? fs.readdirSync(path.join(dir, '.moga', 'arriving')) : []);
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 600 && !ok(); i++) await tick();
  assert.ok(ok(), what);
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const copies = new Set<LiveSync>();
afterEach(() => {
  copies.forEach((s) => s.stop());
  copies.clear();
  Arrived.MEMORY = MEMORY;
});

/** A room (keep: how many changes its log keeps), and copies whose media go through a map; `fetches` counts each download by the sha256 it asked for, and
 * `onFetch` runs as a download begins. */
function setup(keep?: number) {
  const room = memoryRoom('u1', keep);
  const data = new Map<string, Uint8Array>();
  const fetches = new Map<string, number>();
  const hooks: { onFetch?: (rel: string) => void } = {};
  const media: MediaMover = {
    upload: async (abs, _rel, f) => void data.set(f.sha256, fs.readFileSync(abs)),
    fetch: async (rel, f) => {
      fetches.set(f.sha256, (fetches.get(f.sha256) ?? 0) + 1);
      hooks.onFetch?.(rel);
      return data.get(f.sha256)!;
    },
  };
  const copy = (dir: string) => {
    const s = new LiveSync(dir, 'p', { token: () => 'good', connect: () => room.connect('good'), gather: 0, media }).start();
    copies.add(s);
    return s;
  };
  const roomSha = (rel: string) => {
    const v = room.saved.files[rel];
    return isBytes(v) ? v.$bytes.sha256 : undefined;
  };
  return { room, fetches, hooks, copy, roomSha };
}
const write = (s: LiveSync, rel: string, bytes: Uint8Array) => {
  fs.mkdirSync(path.dirname(path.join(s.dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(s.dir, rel), bytes);
  s.noteWrite(path.join(s.dir, rel));
};

for (const where of ['memory', 'a temporary file'] as const)
  test(`bytes that arrive for a file another app holds are kept in ${where}, fetched once, and land once it can be read`, async () => {
    if (where === 'a temporary file') Arrived.MEMORY = 1000;
    const { fetches, hooks, copy, roomSha } = setup();
    const a = crypto.randomBytes(60_000);
    const one = copy(project({ 'moga.json': '{"name":"P"}\n' }));
    write(one, X, a);
    await until(() => roomSha(X) === sha(a), 'a in the room');
    const two = copy(project({}));
    await until(() => shaHere(two.dir, X) === sha(a), 'two has a');
    await two.idle();
    // as the room's newer version starts to come, another app opens two's file and holds it (Windows: EBUSY): its
    // stamp changes and it cannot be read
    const abs = path.join(two.dir, X);
    let free: (() => void) | undefined;
    hooks.onFetch = (rel) => {
      if (rel !== X || free) return;
      const later = new Date(Date.now() + 60_000);
      fs.utimesSync(abs, later, later);
      free = busy(abs);
    };
    const b = crypto.randomBytes(70_000);
    try {
      write(one, X, b);
      await until(() => roomSha(X) === sha(b), 'b in the room');
      await until(() => !!free, 'two starts fetching b');
      // several tries while it stays held: 50, 100, 200, 400 ms
      await wait(900);
      assert.equal(fetches.get(sha(b)), 1, 'b downloaded once, not again at each try');
      assert.equal(shaHere(two.dir, X), sha(a), 'nothing put over the file it cannot read');
      assert.ok(two.status().fetching?.[X], 'b still on its way');
      assert.equal(kept(two.dir).length, where === 'memory' ? 0 : 1, `b kept in ${where}`);
    } finally {
      free?.();
    }
    await until(() => shaHere(two.dir, X) === sha(b), 'once it can be read, b lands');
    await two.idle();
    assert.equal(fetches.get(sha(b)), 1, 'from the bytes kept');
    assert.equal(two.status().fetching, undefined);
    assert.deepEqual(kept(two.dir), [], 'nothing left aside');
    assert.equal(roomSha(X), sha(b), 'and two sent nothing back');
  });

test('bytes kept for a file that cannot be read go when the room names newer ones', async () => {
  Arrived.MEMORY = 1000;
  const { fetches, hooks, copy, roomSha } = setup();
  const one = copy(project({ 'moga.json': '{"name":"P"}\n' }));
  write(one, X, crypto.randomBytes(50_000));
  const two = copy(project({}));
  await until(() => !!roomSha(X) && shaHere(two.dir, X) === roomSha(X), 'two has x');
  await two.idle();
  const abs = path.join(two.dir, X);
  let free: (() => void) | undefined;
  hooks.onFetch = () => {
    if (free) return;
    const later = new Date(Date.now() + 60_000);
    fs.utimesSync(abs, later, later);
    free = busy(abs);
  };
  const [b, c] = [crypto.randomBytes(51_000), crypto.randomBytes(52_000)];
  try {
    write(one, X, b);
    await until(() => kept(two.dir).length === 1, 'b kept aside');
    write(one, X, c);
    await until(() => fetches.get(sha(c)) === 1 && two.status().fetching?.[X]?.total === c.length, 'c on its way');
    await wait(300);
    assert.equal(kept(two.dir).length, 1, 'only c kept: b went');
  } finally {
    free?.();
  }
  await until(() => shaHere(two.dir, X) === sha(c), 'c lands');
  await two.idle();
  assert.deepEqual(kept(two.dir), []);
  assert.equal(fetches.get(sha(b)), 1);
  assert.equal(fetches.get(sha(c)), 1);
});

test('a file replaced by a folder of its name is removed, and the folder’s files are new', async () => {
  const { room, copy, roomSha } = setup();
  const one = copy(project({ 'moga.json': '{"name":"P"}\n' }));
  write(one, X, crypto.randomBytes(40_000));
  await until(() => !!roomSha(X), 'x in the room');
  await one.idle();
  const inner = crypto.randomBytes(30_000);
  fs.rmSync(path.join(one.dir, X));
  write(one, `${X}/take.bin`, inner);
  one.noteWrite(path.join(one.dir, X));
  await until(() => roomSha(`${X}/take.bin`) === sha(inner), 'the folder’s file reaches the room');
  // before, reading a folder (EISDIR) counted as a file there and unreadable: never removed, read again forever
  await until(() => room.saved.files[X] === undefined, 'the file it replaced is removed');
  await one.idle();
});

test('the room’s whole project heard while files here cannot be read writes nothing over them, and what changed in them here goes over it once they can be', async () => {
  // the room's log keeps one change: a copy coming back after two hears the whole project (`state`), not a catchup
  const { room, copy, roomSha } = setup(1);
  const D = 'locales/busy.json';
  const a = crypto.randomBytes(40_000);
  const one = copy(project({ 'moga.json': '{"name":"P"}\n', [D]: '{"a":"1","b":"1"}\n' }));
  write(one, X, a);
  await until(() => roomSha(X) === sha(a) && room.saved.files[D] !== undefined, 'both in the room');
  const two = copy(project({}));
  await until(() => shaHere(two.dir, X) === sha(a) && fs.existsSync(path.join(two.dir, D)), 'two has both');
  await two.idle();
  await one.idle();
  one.stop();
  // while one is away, the person changes both here and two changes both in the room
  const b = crypto.randomBytes(45_000);
  fs.writeFileSync(path.join(one.dir, D), '{"a":"2","b":"1"}\n');
  fs.writeFileSync(path.join(one.dir, X), b);
  fs.writeFileSync(path.join(two.dir, D), '{"a":"1","b":"3"}\n');
  two.noteWrite(path.join(two.dir, D));
  await until(() => JSON.stringify(room.saved.files[D]).includes('"3"'), 'two’s document in the room');
  const c = crypto.randomBytes(50_000);
  write(two, X, c);
  await until(() => roomSha(X) === sha(c) && JSON.stringify(room.saved.files[D]).includes('"3"'), 'two’s changes in the room');
  await two.idle();
  // another app holds both as one comes back
  const joins = room.joins.length;
  const freeD = busy(path.join(one.dir, D));
  const freeX = busy(path.join(one.dir, X));
  try {
    one.start();
    await until(() => one.status().state === 'live' && one.status().rev === room.saved.rev, 'one back');
    await one.idle();
    assert.deepEqual(room.joins.slice(joins), ['state'], 'it heard the whole project');
    await wait(200);
    // before, the room's document and bytes went over the person's: their change to it was lost
    assert.equal(fs.readFileSync(path.join(one.dir, D), { encoding: 'utf8', flag: 'r+' }), '{"a":"2","b":"1"}\n', 'the document here stays');
    assert.equal(shaHere(one.dir, X), sha(b), 'and so do the bytes');
    assert.ok(JSON.stringify(room.saved.files[D]).includes('"3"') && roomSha(X) === sha(c), 'nothing sent for them yet');
  } finally {
    freeX();
    freeD();
  }
  // once they can be read: the document's change here goes over the room's (two's change kept), the bytes written here
  // are newer than the room's and go as a change, as a write over a file on its way does
  await until(() => JSON.stringify(room.saved.files[D]) === JSON.stringify({ a: '2', b: '3' }), 'the change here goes over the room’s');
  await until(() => roomSha(X) === sha(b), 'the bytes here go');
  await one.idle();
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(one.dir, D), 'utf8')), { a: '2', b: '3' }, 'two’s change is here too');
  assert.equal(shaHere(one.dir, X), sha(b));
  await until(() => shaHere(two.dir, X) === sha(b), 'and two gets them');
  assert.equal(one.status().held, undefined, 'nothing held any more');
});

test('a run set aside while a file it changed cannot be read waits for it: not sent meanwhile, set aside once it can be', async () => {
  const dir = project({});
  const F = 'locales/x.json';
  const abs = path.join(dir, F);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, '{"a":"run"}\n'); // the run wrote it, then lost its lease
  const shadow: Files = { [F]: { a: '1' } };
  const dirty = new Set([F]);
  let held = true;
  let chain = Promise.resolve();
  const fences = new Fences(dir, {
    queue: (fn) => void (chain = chain.then(fn).catch(() => {})),
    lock: async (fn) => fn(),
    changed: () => dirty,
    shadow: () => shadow,
    // one that cannot be read reads as the room has it, as the copy's read does
    read: (files) => Object.fromEntries(files.map((f) => [f, held ? shadow[f] : JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))])),
    unread: () => held,
    write: (files, values) => files.forEach((f) => fs.writeFileSync(path.join(dir, f), JSON.stringify(values[f]) + '\n')),
    wrote: () => {},
  });
  const ask = { id: 'k1', chat: 'c1', home: { id: 'mac', name: 'Mac' }, input: { text: 'x' }, at: new Date().toISOString() } as Ask;
  await fences.set(ask, 'cancelled', [], { chat: 'c1', message: 'k1', since: new Date().toISOString() });
  assert.ok(fences.waits(F), 'it waits: never sent as the person’s');
  assert.deepEqual(fences.aside, []);
  assert.equal(fs.readFileSync(abs, 'utf8'), '{"a":"run"}\n', 'nothing written over it');
  held = false;
  await until(() => !fences.waits(F) && fences.aside.length === 1, 'set aside once it can be read');
  assert.deepEqual(JSON.parse(fs.readFileSync(abs, 'utf8')), { a: '1' }, 'back to the room’s');
  assert.equal(fs.readFileSync(path.join(dir, '.moga', 'fenced', 'k1', F), 'utf8'), '{"a":"run"}\n', 'the run’s kept aside');
  assert.ok(!dirty.has(F));
  const said = JSON.parse(fs.readFileSync(path.join(dir, 'chats', 'c1.json'), 'utf8')).messages.filter((m: { id: string }) => m.id === 'k1-fenced');
  assert.equal(said.length, 1, 'the conversation says it once');
  assert.deepEqual(said[0].kept.files, [F]);
});
