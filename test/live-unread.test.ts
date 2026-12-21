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
import { LiveSync, type LiveSyncOptions, type MediaMover } from '../ops/live-sync.ts';
import { Arrived, Unread } from '../ops/live-unread.ts';
import { gate } from './live-ask-devices.ts';
import { busy, memoryRoom, project, tick } from './live-room.ts';

Unread.RETRY = 50;
const X = 'media/clip.mp4';
const sha = (b: Uint8Array) => 'sha256-' + crypto.createHash('sha256').update(b).digest('hex');
/** The file's sha256 here, read as no stubbed app holds it (busy() refuses reads only). */
const shaHere = (dir: string, rel: string) => (fs.existsSync(path.join(dir, rel)) ? sha(fs.readFileSync(path.join(dir, rel), { flag: 'r+' })) : undefined);
/** The temporary files beside the file (ops/write-atomic.ts tempBeside): bytes fetched and kept aside. */
const kept = (dir: string) => fs.readdirSync(path.join(dir, path.dirname(X))).filter((f) => /\.moga-\d+-[0-9a-z]+\.tmp$/.test(f));
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 600 && !ok(); i++) await tick();
  assert.ok(ok(), what);
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const copies = new Set<LiveSync>();
afterEach(() => {
  copies.forEach((s) => s.stop());
  copies.clear();
});

/** A room (keep: how many changes its log keeps), and copies whose media go through a map; `fetches` counts each download by the sha256 it asked for, and
 * `onFetch` runs as a download begins. */
function setup(keep?: number) {
  const room = memoryRoom('u1', keep);
  const data = new Map<string, Uint8Array>();
  const fetches = new Map<string, number>();
  const hooks: { onFetch?: (rel: string, into: string, progress?: (done: number) => void, halted?: () => boolean) => void | Promise<void> } = {};
  const media: MediaMover = {
    upload: async (abs, _rel, f) => void data.set(f.sha256, fs.readFileSync(abs)),
    fetch: async (rel, f, into, progress, halted) => {
      fetches.set(f.sha256, (fetches.get(f.sha256) ?? 0) + 1);
      await hooks.onFetch?.(rel, into, progress, halted);
      fs.writeFileSync(into, data.get(f.sha256)!);
      return 'fetched';
    },
  };
  const copy = (dir: string, callbacks: Pick<LiveSyncOptions, 'onRemote' | 'onState' | 'lock'> = {}) => {
    const s = new LiveSync(dir, 'p', { token: () => 'good', connect: () => room.connect('good'), gather: 0, media, ...callbacks }).start();
    copies.add(s);
    return s;
  };
  const roomSha = (rel: string) => {
    const v = room.saved.files[rel];
    return isBytes(v) ? v.$bytes.sha256 : undefined;
  };
  return { room, fetches, hooks, copy, roomSha };
}
/** As busy(), and a file renamed over it is refused too, as Windows refuses one another app holds open. */
function held(abs: string) {
  const free = busy(abs);
  const { renameSync } = fs;
  fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
    if (typeof to === 'string' && path.resolve(to) === abs) throw Object.assign(new Error(`EBUSY: resource busy or locked, rename '${to}'`), { code: 'EBUSY' });
    return renameSync(from, to);
  }) as typeof fs.renameSync;
  return () => {
    fs.renameSync = renameSync;
    free();
  };
}
const write = (s: LiveSync, rel: string, bytes: Uint8Array) => {
  fs.mkdirSync(path.dirname(path.join(s.dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(s.dir, rel), bytes);
  s.noteWrite(path.join(s.dir, rel));
};

test('bytes that arrive for a file another app holds are kept in the file they came into, fetched once, and land once it can be read', async () => {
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
    assert.equal(kept(two.dir).length, 1, 'b kept beside the file');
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

test('a file nobody changed here that cannot be opened while another copy updates it gets the room’s version once it can be, and nothing goes back', async () => {
  const { room, fetches, copy, roomSha } = setup();
  const a = crypto.randomBytes(60_000);
  const one = copy(project({ 'moga.json': '{"name":"P"}\n' }));
  write(one, X, a);
  await until(() => roomSha(X) === sha(a), 'a in the room');
  const two = copy(project({}));
  await until(() => shaHere(two.dir, X) === sha(a), 'two has a');
  await two.idle();
  // two looks at the file it fetched (unchanged here: not a change), and has no hash of it in memory (a copy hashes a
  // file when it reads it as changed, and keeps those only while it runs), so reading it means opening it
  await wait(100);
  two.noteWrite(path.join(two.dir, X));
  await wait(100);
  await two.idle();
  delete (two as unknown as { hashes: Record<string, unknown> }).hashes[X];
  // an editor on two holds the file exclusively (Windows: opening and replacing it are refused), its stamp unchanged,
  // while one changes it
  const free = held(path.join(two.dir, X));
  const b = crypto.randomBytes(70_000);
  let rev: number;
  try {
    write(one, X, b);
    await until(() => roomSha(X) === sha(b) && fetches.get(sha(b)) === 1, 'b in the room, and two fetching it');
    rev = room.saved.rev;
    await wait(400);
    assert.equal(shaHere(two.dir, X), sha(a), 'nothing put over it while it is held');
  } finally {
    free();
  }
  // before, the fetch began over `?` with nothing to judge the bytes by: the file's own stamp ended it as a write here,
  // b was dropped, and once it could be read a went back over the room's b
  await until(() => shaHere(two.dir, X) === sha(b), 'once it can be, b lands');
  await two.idle();
  await wait(200);
  assert.equal(roomSha(X), sha(b), 'the room keeps b');
  assert.equal(room.saved.rev, rev, 'two sent nothing back');
  assert.equal(fetches.get(sha(b)), 1, 'fetched once');
  assert.equal(two.status().fetching, undefined);
});

test('bytes that arrive after the copy stopped are dropped: nothing kept aside or written', async () => {
  const { hooks, copy, roomSha } = setup();
  const a = crypto.randomBytes(50_000);
  const one = copy(project({ 'moga.json': '{"name":"P"}\n' }));
  write(one, X, a);
  const two = copy(project({}));
  await until(() => roomSha(X) === sha(a) && shaHere(two.dir, X) === sha(a), 'two has a');
  await two.idle();
  const abs = path.join(two.dir, X);
  let free: (() => void) | undefined;
  // the file is held as b starts to come, and the copy stops before b is here
  hooks.onFetch = (rel) => {
    if (rel !== X || free) return;
    const later = new Date(Date.now() + 60_000);
    fs.utimesSync(abs, later, later);
    free = busy(abs);
    two.stop();
  };
  const b = crypto.randomBytes(51_000);
  try {
    write(one, X, b);
    await until(() => !!free, 'two starts fetching b');
    await wait(300);
  } finally {
    free?.();
  }
  await wait(200);
  assert.deepEqual(kept(two.dir), [], 'no temporary file left that no sweep takes while this process lives');
  assert.equal(shaHere(two.dir, X), sha(a), 'nothing written by a stopped copy');
});

test('an old download finishing after restart cannot publish or block its replacement when cleanup fails once', { timeout: 15000 }, async (t) => {
  const { hooks, copy, roomSha } = setup();
  const one = copy(project({ 'moga.json': '{"name":"P"}\n' }));
  const a = crypto.randomBytes(50000);
  const b = crypto.randomBytes(51000);
  write(one, X, a);
  await until(() => roomSha(X) === sha(a), 'first clip saved');
  let remote = 0;
  let stale = 0;
  const two = copy(project({}), {
    onRemote: (files) => {
      if (files.includes(X)) remote++;
    },
    onState: (s) => {
      if (s.fetching?.[X]?.done === 41999) stale++;
    },
  });
  await until(() => shaHere(two.dir, X) === sha(a), 'first clip received');
  await two.idle();
  const old = gate();
  const fresh = gate();
  let first = '';
  let second = '';
  let stopped = false;
  hooks.onFetch = async (rel, into, progress, halted) => {
    if (rel !== X) return;
    if (first) {
      second = into;
      await fresh.promise;
      return;
    }
    first = into;
    await old.promise;
    stopped = !!halted?.();
    progress?.(41999);
  };
  let faults = 0;
  const release = Arrived.prototype.release;
  t.mock.method(Arrived.prototype, 'release', function (this: Arrived, file: string | null | undefined) {
    if (file === first && !faults) {
      faults++;
      throw Object.assign(new Error('held'), { code: 'EBUSY' });
    }
    release.call(this, file);
  });
  try {
    write(one, X, b);
    await until(() => !!first, 'first session waiting');
    two.stop();
    two.start();
    await until(() => !!second && two.state === 'live', 'new session waiting');
    const before = remote;
    old.resolve();
    await until(() => faults === 1, 'cleanup retried');
    assert.equal(stopped, true);
    assert.equal(stale, 0);
    assert.equal(remote, before);
    assert.equal(shaHere(two.dir, X), sha(a));
    assert.ok(!fs.existsSync(first));
    fresh.resolve();
    await two.idle();
    assert.equal(shaHere(two.dir, X), sha(b));
    assert.deepEqual(kept(two.dir), []);
    assert.equal(two.status().fetching, undefined);
  } finally {
    old.resolve();
    fresh.resolve();
  }
});

test('bytes kept for a file that cannot be read go when the room names newer ones', async () => {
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

test('a file that could not be read at a restart, which the room removed meanwhile, is removed here once it can be read unless it changed here', async () => {
  const { room, copy, roomSha } = setup();
  const [D, E] = ['locales/gone.json', 'locales/mine.json'];
  const one = copy(project({ 'moga.json': '{"name":"P"}\n', [D]: '{"a":"1"}\n', [E]: '{"a":"1"}\n' }));
  write(one, X, crypto.randomBytes(40_000));
  await until(() => !!roomSha(X) && room.saved.files[D] !== undefined && room.saved.files[E] !== undefined, 'all in the room');
  const two = copy(project({}));
  await until(() => [X, D, E].every((f) => fs.existsSync(path.join(two.dir, f))), 'two has them');
  await two.idle();
  await one.idle();
  one.stop();
  // while one is away, two removes them; the person changed only E on one
  fs.writeFileSync(path.join(one.dir, E), '{"a":"2"}\n');
  for (const f of [X, D, E]) {
    fs.rmSync(path.join(two.dir, f));
    two.noteWrite(path.join(two.dir, f));
  }
  await until(() => [X, D, E].every((f) => room.saved.files[f] === undefined), 'removed in the room');
  await two.idle();
  // another app holds all three as one starts again (in a new process: no hash of them in memory)
  delete (one as unknown as { hashes: Record<string, unknown> }).hashes[X];
  const frees = [X, D, E].map((f) => busy(path.join(one.dir, f)));
  try {
    one.start();
    await until(() => one.status().state === 'live' && one.status().rev === room.saved.rev, 'one back');
    await one.idle();
    await wait(200);
    assert.deepEqual(
      [X, D, E].filter((f) => !fs.existsSync(path.join(one.dir, f))),
      [],
      'nothing removed while they cannot be read',
    );
  } finally {
    frees.reverse().forEach((free) => free()); // each puts back what the one before it stubbed
  }
  // before, a file the room removed came back as an add once it could be read, though nobody here touched it
  await until(() => !fs.existsSync(path.join(one.dir, D)) && !fs.existsSync(path.join(one.dir, X)), 'the untouched ones go here too');
  await until(() => room.saved.files[E] !== undefined, 'the one changed here goes back as the person’s');
  await one.idle();
  await wait(200);
  assert.equal(room.saved.files[D], undefined, 'the document is not sent back');
  assert.equal(room.saved.files[X], undefined, 'nor are the bytes');
  assert.deepEqual(room.saved.files[E], { a: '2' });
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
    agree: (files) => files.forEach((f) => dirty.delete(f)),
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

test('a run waiting to be set aside writes nothing once its copy stopped, and is set aside when it starts again', async () => {
  const dir = project({});
  const F = 'locales/x.json';
  const abs = path.join(dir, F);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, '{"a":"run"}\n');
  const shadow: Files = { [F]: { a: '1' } };
  const dirty = new Set([F]);
  let held = true;
  let chain = Promise.resolve();
  const fences = new Fences(dir, {
    queue: (fn) => void (chain = chain.then(fn).catch(() => {})),
    lock: async (fn) => fn(),
    changed: () => dirty,
    shadow: () => shadow,
    read: (files) => Object.fromEntries(files.map((f) => [f, held ? shadow[f] : JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))])),
    unread: () => held,
    write: (files, values) => files.forEach((f) => fs.writeFileSync(path.join(dir, f), JSON.stringify(values[f]) + '\n')),
    agree: (files) => files.forEach((f) => dirty.delete(f)),
    wrote: () => {},
  });
  const ask = { id: 'k1', chat: 'c1', home: { id: 'mac', name: 'Mac' }, input: { text: 'x' }, at: new Date().toISOString() } as Ask;
  await fences.set(ask, 'cancelled', [], { chat: 'c1', message: 'k1', since: new Date().toISOString() });
  assert.ok(fences.waits(F));
  fences.stop();
  held = false;
  await wait(Unread.RETRY * 4);
  assert.equal(fs.readFileSync(abs, 'utf8'), '{"a":"run"}\n', 'a stopped copy writes nothing');
  assert.deepEqual(fences.aside, []);
  assert.ok(fences.waits(F), 'still waits, never sent as the person’s');
  fences.start();
  await until(() => !fences.waits(F) && fences.aside.length === 1, 'set aside once started again');
  assert.deepEqual(JSON.parse(fs.readFileSync(abs, 'utf8')), { a: '1' });
});

test('starting fences that already run leaves one try waiting, not another beside it', async () => {
  const dir = project({});
  const F = 'locales/x.json';
  fs.mkdirSync(path.join(dir, 'locales'), { recursive: true });
  fs.writeFileSync(path.join(dir, F), '{"a":"run"}\n');
  const shadow: Files = { [F]: { a: '1' } };
  let looks = 0;
  let chain = Promise.resolve();
  const fences = new Fences(dir, {
    queue: (fn) => void (chain = chain.then(fn).catch(() => {})),
    lock: async (fn) => fn(),
    changed: () => (looks++, new Set([F])),
    shadow: () => shadow,
    read: (files) => Object.fromEntries(files.map((f) => [f, shadow[f]])),
    unread: () => true,
    write: () => {},
    agree: () => {},
    wrote: () => {},
  });
  const ask = { id: 'k2', chat: 'c2', home: { id: 'mac', name: 'Mac' }, input: { text: 'x' }, at: new Date().toISOString() } as Ask;
  await fences.set(ask, 'cancelled', [], { chat: 'c2', message: 'k2', since: new Date().toISOString() });
  fences.start();
  fences.start();
  await wait(Unread.RETRY * 2.5);
  fences.stop();
  assert.ok(looks <= 4, `one try at a time (${looks} looks)`);
});
