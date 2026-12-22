// A live-synced, end-to-end encrypted project on a device that does not hold its key (ops/live-sealed.ts,
// docs/decisions/sync.md#e2ee, formal/e2ee/Locked.tla): a new device, a device whose key was taken away, a copy that
// edits while it waits and one that hears another copy's change meanwhile. Whatever it does, nothing goes up plain,
// the room loses nothing, no file here is written empty or half, no bytes are fetched for nothing, and once the key is
// here (and after a restart) every copy holds the same bytes. One MOGA home whose key is moved aside and back stands
// for "this device"; the copy that writes with the key runs only while it is there. Throwaway projects and homes only.
import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../hub/local.ts';
import type { Env } from '../hub/worker.ts';
import { joinedAs, RoomCore, type FromRoom, type ToRoom } from '../hub/room.ts';
import { keepRoomBytes } from '../hub/space.ts';
import { seedPerson, seedSession } from '../hub/people.ts';
import { isBytes, type Applied, type Bytes, type Change, type Files } from '../core/sync-patch.ts';
import type { Agreed } from '../ops/live-options.ts';
import { LiveSync, hubMedia, type Socket } from '../ops/live-sync.ts';
import { FetchStamps, KeyWait } from '../ops/live-sealed.ts';
import { Unread } from '../ops/live-unread.ts';
import { busy } from './live-room.ts';
import { entryAt, setUpload } from '../ops/media-ids.ts';
import { mediaStateOf } from '../ops/media-state.ts';
import { addSink, type Entry } from '../core/log.ts';
import * as seal from '../ops/seal.ts';

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
process.env.MOGA_HOME = HOME;
const bucket = r2();
const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'secret' };
const { server, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
const TOKEN = `mh_user_ana.${'1'.repeat(64)}`;
process.env.MOGA_HUB_TOKEN = TOKEN;
after(() => server.close());
await seedPerson(env, 'user_ana', 'Ana', null);
await seedSession(env, 'user_ana', TOKEN);
const made = await fetch(`${url}/v1/projects`, {
  method: 'POST',
  headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
  body: JSON.stringify({ name: 'Locked' }),
});
const ROOM = ((await made.json()) as { id: string }).id;
KeyWait.RETRY = 50;
Unread.RETRY = 50;

const log: Entry[] = [];
after(addSink((e) => log.push(e), 'debug'));

const tick = () => new Promise((r) => setTimeout(r, 5));
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 600 && !ok(); i++) await tick();
  assert.ok(ok(), what);
}
/** A while for messages and writes to go round when there is no state to wait for (an absence: nothing sent). */
const settle = () => new Promise((r) => setTimeout(r, 300));
/** A file's contents as no stubbed app holds it (busy() refuses reads only). */
const readHeld = (abs: string) => fs.readFileSync(abs, { flag: 'r+' });
const sha = (b: Uint8Array) => 'sha256-' + crypto.createHash('sha256').update(b).digest('hex');

// ——— the room in memory, whose messages to one copy can be held back ———
let saved = { rev: 0, owner: null as string | null, files: {} as Files };
const applied: Applied[] = [];
/** The room's log no longer reaches back: a copy saying hello gets the whole project (`state`), never a catchup. */
let trimmed = false;
const core = new RoomCore({
  load: async () => structuredClone(saved),
  save: async (rev, o, files, a) => {
    saved = { rev, owner: o, files: { ...saved.files, ...files } };
    for (const [k, v] of Object.entries(files)) if (v === undefined) delete saved.files[k];
    if (a) applied.push(structuredClone(a));
  },
  since: async (rev) => (trimmed ? null : applied.filter((a) => a.rev > rev)),
  bytes: (added, gone) => keepRoomBytes(env, ROOM, 'user_ana', added, gone),
});
/** Whether the room applied a change of a whole file since `from`: its new value (is), or its removal. */
const landed = (file: string, is?: (v: unknown) => boolean, from = 0) =>
  applied.slice(from).some((a) => a.changes.some((c) => c.file === file && !c.path.length && (is ? 'value' in c && is(c.value) : !('value' in c))));
/** Every change each copy sent, by the copy's tag. */
const sent: { tag: string; c: Change }[] = [];
const joined = new Set<Socket>();
const held = new Map<string, (() => void)[] | null>();
let chain = Promise.resolve();
let n = 0;
const deliver = (tag: string, fn: () => void) => {
  const q = held.get(tag);
  if (q) q.push(fn);
  else setTimeout(fn, 0);
};
const connect = (tag: string) => (): Socket => {
  const id = `c${++n}`;
  let name = id;
  const s: Socket & { tag?: string } = {
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
    close: () => void joined.delete(s),
    send: (text) => {
      const m = JSON.parse(text) as ToRoom;
      if (m.t === 'change') for (const c of m.changes) sent.push({ tag, c });
      chain = chain.then(async () => {
        const out = await core.receive(m.t === 'hello' ? id : name, { id: 'user_ana', admin: false }, m);
        if (m.t === 'hello') name = joinedAs(out) ?? id;
        if (m.t === 'hello') joined.add(s);
        for (const { to, msg } of out)
          for (const x of to === 'all' ? [...joined] : [s])
            deliver((x as { tag?: string }).tag!, () => x.onmessage?.({ data: JSON.stringify(msg satisfies FromRoom) }));
      });
    },
  };
  s.tag = tag;
  setTimeout(() => s.onopen?.(), 0);
  return s;
};
const hold = (tag: string) => held.set(tag, []);
const release = (tag: string) => {
  const q = held.get(tag) ?? [];
  held.delete(tag);
  for (const fn of q) setTimeout(fn, 0);
};

// ——— this device's key, there or not ———
const keyFile = path.join(HOME, 'e2ee.json');
const key = seal.newAccountKey();
seal.saveDeviceKey(key);
const recovery = seal.recoveryCode(key);
const lock = () => fs.renameSync(keyFile, keyFile + '.aside');
const unlock = () => fs.renameSync(keyFile + '.aside', keyFile);

// ——— the copies ———
function project(files: Record<string, string | Buffer>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-locked-'));
  for (const [f, v] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), v);
  }
  return dir;
}
const agreed = new Map<string, Agreed>();
/** Every copy started, each stopped at the end whatever failed (its timers and fetches let go). */
const copies = new Set<LiveSync>();
// a test that failed half way leaves the next as it starts: no copy running, nothing held back, the key here
afterEach(() => {
  copies.forEach((s) => s.stop());
  copies.clear();
  trimmed = false;
  for (const tag of held.keys()) release(tag);
  if (fs.existsSync(keyFile + '.aside')) unlock();
});
/** Bytes the copies' fetches reported (a progress total each time: only ever compared with nothing). */
let fetched = 0;
function copy(dir: string, tag: string) {
  const mover = hubMedia(
    ROOM,
    async (rel, u) => {
      if (setUpload(s.dir, rel, u)) s.noteWrite(path.join(s.dir, 'library', 'media.json'));
    },
    false,
    undefined,
    dir,
  );
  const counted = {
    ...mover,
    fetch: (rel: string, f: never, into: string, p?: (n: number) => void) => mover.fetch(rel, f, into, (d) => ((fetched += d), p?.(d))),
  };
  const s: LiveSync = new LiveSync(dir, ROOM, {
    token: () => 'x',
    connect: connect(tag),
    gather: 0,
    media: counted,
    agreed: agreed.get(dir) ?? null,
    onAgreed: (a) => agreed.set(dir, structuredClone(a)),
  }).start();
  copies.add(s);
  return s;
}
const write = (s: LiveSync, rel: string, bytes: string | Buffer) => {
  fs.mkdirSync(path.dirname(path.join(s.dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(s.dir, rel), bytes);
  s.noteWrite(path.join(s.dir, rel));
};
const live = (s: LiveSync, what: string) => until(() => s.status().state === 'live', what);
const roomSha = (rel: string) => {
  const v = saved.files[rel];
  return isBytes(v) ? v.$bytes.sha256 : undefined;
};
const shaHere = (dir: string, rel: string) => (fs.existsSync(path.join(dir, rel)) ? sha(fs.readFileSync(path.join(dir, rel))) : undefined);
async function r2Holds(plain: Buffer) {
  for (const k of bucket.keys()) if (Buffer.from(await (await bucket.get(k))!.arrayBuffer()).includes(plain.subarray(1000, 1064))) return true;
  return false;
}

const config = JSON.stringify({ name: 'P', e2ee: { key: seal.fingerprint(key), salt: 'aabbccddeeff00112233445566778899' } }) + '\n';
const v1 = crypto.randomBytes(100_000);
const v2 = crypto.randomBytes(110_000);
const v3 = crypto.randomBytes(120_000);
const y = crypto.randomBytes(90_000);
const oneDir = project({ 'moga.json': config, 'media/x.bin': v1, 'locales/en.json': '{}\n' });
const twoDir = project({});
const threeDir = project({});

test('a new device without the key joins: documents come, media waits on its way, nothing empty, nothing fetched, the room unchanged', async () => {
  const one = copy(oneDir, 'one');
  await live(one, 'the first copy starts the room');
  await one.idle();
  await until(() => roomSha('media/x.bin') === sha(v1), 'x is in the room');
  one.stop();
  lock();
  const rev = saved.rev;
  const three = copy(threeDir, 'three');
  await live(three, 'the new device joins');
  await until(() => !!three.status().fetching?.['media/x.bin'], 'x is on its way');
  await three.idle();
  assert.ok(fs.existsSync(path.join(threeDir, 'moga.json')), 'moga.json, never sealed, comes');
  assert.ok(!fs.existsSync(path.join(threeDir, 'media/x.bin')), 'no file written in place of one it cannot open, empty or not');
  assert.deepEqual(Object.keys(three.status().fetching ?? {}), ['media/x.bin'], 'the file stays on its way');
  assert.equal(fetched, 0, 'no byte fetched for nothing');
  assert.equal(saved.rev, rev, 'the room heard nothing from it');
  three.stop();
  unlock();
  const again = copy(threeDir, 'three');
  await live(again, 'with the key');
  await until(() => shaHere(threeDir, 'media/x.bin') === sha(v1), 'with the key the file arrives whole');
  await again.idle();
  assert.equal(saved.rev, rev, 'and the room is as it was');
  again.stop();
});

test('a device whose key was taken away hears new files and changes, and removes or sends back nothing once it has it again', async () => {
  // two joins with the key and has x as v1
  const two = copy(twoDir, 'two');
  await live(two, 'two joins');
  await until(() => shaHere(twoDir, 'media/x.bin') === sha(v1), 'two has x');
  await two.idle();
  two.stop();
  // meanwhile another copy changes x and adds y
  const one = copy(oneDir, 'one');
  await live(one, 'one again');
  write(one, 'media/x.bin', v2);
  write(one, 'media/y.bin', y);
  await until(() => roomSha('media/x.bin') === sha(v2) && roomSha('media/y.bin') === sha(y), 'x v2 and y in the room');
  await one.idle();
  one.stop();
  // two starts again without its key
  lock();
  const rev = saved.rev;
  const before = fetched;
  const locked = copy(twoDir, 'two');
  await live(locked, 'two without its key');
  await until(() => Object.keys(locked.status().fetching ?? {}).length === 2, 'both on their way');
  await locked.idle();
  assert.equal(shaHere(twoDir, 'media/x.bin'), sha(v1), 'its x stays as it was, not overwritten');
  assert.ok(!fs.existsSync(path.join(twoDir, 'media/y.bin')), 'y is not written');
  assert.deepEqual(Object.keys(locked.status().fetching ?? {}).sort(), ['media/x.bin', 'media/y.bin'], 'both on their way');
  assert.equal(fetched, before, 'nothing fetched for nothing');
  locked.stop();
  // and again with it: before the fix it removed y from the room (it had taken y as here) and kept a stale x
  unlock();
  const back = copy(twoDir, 'two');
  await live(back, 'two with its key');
  await until(() => shaHere(twoDir, 'media/y.bin') === sha(y) && shaHere(twoDir, 'media/x.bin') === sha(v2), 'both arrive');
  await back.idle();
  assert.equal(saved.rev, rev, 'it sent nothing: y is not removed, x not taken back');
  assert.equal(roomSha('media/y.bin'), sha(y));
  assert.equal(roomSha('media/x.bin'), sha(v2));
  back.stop();
});

test('a running copy that loses its key hears a change, fetches it once the key is back, and never sends its stale bytes', async () => {
  const two = copy(twoDir, 'two');
  await live(two, 'two');
  await two.idle();
  const one = copy(oneDir, 'one');
  await live(one, 'one');
  // two hears nothing until one's change is in the room and the key is gone
  hold('two');
  write(one, 'media/x.bin', v3);
  await until(() => roomSha('media/x.bin') === sha(v3), 'x v3 in the room');
  await one.idle();
  one.stop();
  lock();
  release('two');
  await until(() => !!two.status().fetching?.['media/x.bin'], 'the newer x is on its way');
  await two.idle();
  assert.equal(shaHere(twoDir, 'media/x.bin'), sha(v2), 'its bytes stay as they were');
  assert.deepEqual(Object.keys(two.status().fetching ?? {}), ['media/x.bin'], 'and the room’s newer x is on its way, not taken as here');
  two.stop();
  const rev = saved.rev;
  unlock();
  const back = copy(twoDir, 'two');
  await live(back, 'two with its key');
  await until(() => shaHere(twoDir, 'media/x.bin') === sha(v3), 'the newer x arrives');
  await back.idle();
  assert.equal(saved.rev, rev, 'its older x never went back up');
  assert.equal(roomSha('media/x.bin'), sha(v3));
  back.stop();
});

test('edits while locked: documents go, media waits unsent and nothing plain reaches the Hub; with the key it goes sealed', async () => {
  const two = copy(twoDir, 'two');
  await live(two, 'two');
  await two.idle();
  lock();
  const edit = crypto.randomBytes(80_000);
  write(two, 'media/x.bin', edit);
  write(two, 'locales/en.json', '{ "hello": "你好" }\n');
  await until(() => JSON.stringify(saved.files['locales/en.json'] ?? '').includes('你好'), 'the document reaches the room');
  await until(() => (two.status().locked ?? []).includes('media/x.bin'), 'the media edit waits for the key, and says so');
  assert.equal(roomSha('media/x.bin'), sha(v3), 'the room keeps its x');
  assert.ok(!(await r2Holds(edit)), 'nothing of it went up plain');
  unlock();
  await until(() => roomSha('media/x.bin') === sha(edit), 'with the key it goes');
  await two.idle();
  assert.equal(two.status().locked, undefined);
  assert.ok(!(await r2Holds(edit)), 'sealed');
  const one = copy(oneDir, 'one');
  await live(one, 'one');
  await until(() => shaHere(oneDir, 'media/x.bin') === sha(edit), 'the other copy gets the same bytes');
  await one.idle();
  one.stop();
  two.stop();
});

// UAT (#2042): after e2ee_unlock a held file said 待解锁 until the next retry, up to KeyWait.RETRY (30 s) later. Saving
// the key (what e2ee_unlock does) sends what waited for it at once.
test('unlocking sends what waited for the key at once, not at the next retry', async () => {
  const retry = KeyWait.RETRY;
  KeyWait.RETRY = 60_000;
  const two = copy(twoDir, 'two');
  try {
    await live(two, 'two');
    await two.idle();
    lock();
    const edit = crypto.randomBytes(70_000);
    write(two, 'media/x.bin', edit);
    await until(() => (two.status().locked ?? []).includes('media/x.bin'), 'the media edit waits for the key');
    fs.rmSync(keyFile + '.aside');
    seal.saveDeviceKey(key); // e2ee_unlock
    // well before the next retry, or the next look at the files' stamps (LOOK_MS, 3 s and more)
    const at = performance.now();
    while (roomSha('media/x.bin') !== sha(edit) && performance.now() - at < 1500) await tick();
    assert.equal(roomSha('media/x.bin'), sha(edit), 'with the key it goes at once');
    await two.idle();
    assert.equal(two.status().locked, undefined);
  } finally {
    KeyWait.RETRY = retry;
    two.stop();
  }
});

test('writing over a file on its way while locked ends that fetch: the bytes wait for the key, across a restart, then reach the room', async () => {
  const X = 'media/x.bin';
  const two = copy(twoDir, 'two');
  await live(two, 'two');
  await two.idle();
  const one = copy(oneDir, 'one');
  await live(one, 'one');
  await until(() => shaHere(oneDir, X) === roomSha(X), 'one has the room’s x');
  // another device changes x; two hears it only once its key is gone, so x is on its way there
  hold('two');
  const theirs = crypto.randomBytes(70_000);
  write(one, X, theirs);
  await until(() => roomSha(X) === sha(theirs), 'their x in the room');
  await one.idle();
  one.stop();
  lock();
  release('two');
  await until(() => !!two.status().fetching?.[X], 'their x is on its way to two');
  // the person writes x on two meanwhile (before the fix: ignored, then overwritten once the key came)
  const mine = crypto.randomBytes(75_000);
  write(two, X, mine);
  await until(() => (two.status().locked ?? []).includes(X), 'a change here that waits for the key');
  assert.equal(two.status().fetching?.[X], undefined, 'the fetch it wrote over ended');
  // a document sent meanwhile: x is still said to wait
  write(two, 'locales/en.json', '{ "bye": "再见" }\n');
  await until(() => JSON.stringify(saved.files['locales/en.json'] ?? '').includes('再见'), 'the document goes');
  assert.deepEqual(two.status().locked, [X]);
  two.stop();
  const again = copy(twoDir, 'two');
  await live(again, 'two again, still without its key');
  await until(() => (again.status().locked ?? []).includes(X), 'still a change here after a restart');
  assert.equal(again.status().fetching?.[X], undefined, 'not on its way again');
  assert.equal(shaHere(twoDir, X), sha(mine));
  assert.equal(roomSha(X), sha(theirs));
  unlock();
  await until(() => roomSha(X) === sha(mine), 'with the key the person’s bytes reach the room');
  await again.idle();
  assert.equal(shaHere(twoDir, X), sha(mine), 'never overwritten by what was on its way');
  assert.ok(!(await r2Holds(mine)), 'sealed');
  again.stop();
});

/** Two has x on its way while locked: another copy changed it, heard only once the key went away. Answers their x. */
async function onItsWay(X: string) {
  const two = copy(twoDir, 'two');
  await live(two, 'two');
  await two.idle();
  const one = copy(oneDir, 'one');
  await live(one, 'one');
  await until(() => shaHere(oneDir, X) === roomSha(X), 'one has the room’s x');
  hold('two');
  const theirs = crypto.randomBytes(70_000);
  write(one, X, theirs);
  await until(() => roomSha(X) === sha(theirs), 'their x in the room');
  await one.idle();
  one.stop();
  lock();
  release('two');
  await until(() => !!two.status().fetching?.[X], 'their x is on its way to two');
  return { two, theirs };
}

test('a write over a file on its way, heard first by a start again whose room removed it meanwhile, stays and reaches the room', async () => {
  const X = 'media/x.bin';
  const { two } = await onItsWay(X);
  two.stop();
  // the person writes x while the copy is not running: only the start again's look can see it
  const mine = crypto.randomBytes(76_000);
  fs.writeFileSync(path.join(twoDir, X), mine);
  // another device removes x meanwhile
  unlock();
  const one = copy(oneDir, 'one');
  await live(one, 'one');
  await until(() => !!roomSha(X) && shaHere(oneDir, X) === roomSha(X), 'one has their x');
  fs.rmSync(path.join(oneDir, X));
  one.noteWrite(path.join(oneDir, X));
  await until(() => saved.files[X] === undefined, 'x removed from the room');
  await one.idle();
  one.stop();
  lock();
  // before the fix the room's whole project (state) measured x as still on its way, unchanged here, and removed it
  trimmed = true;
  const again = copy(twoDir, 'two');
  await live(again, 'two again, without its key');
  trimmed = false;
  await until(() => (again.status().locked ?? []).includes(X), 'the person’s x waits for the key');
  assert.equal(shaHere(twoDir, X), sha(mine), 'the person’s bytes stay');
  unlock();
  await until(() => roomSha(X) === sha(mine), 'with the key they reach the room');
  await again.idle();
  again.stop();
});

test('touching a file on its way without changing it keeps the fetch: its older bytes never go over the room’s', async () => {
  const X = 'media/x.bin';
  const { two, theirs } = await onItsWay(X);
  const was = shaHere(twoDir, X);
  // an editor or a copy tool sets its time: the stamp changes, the bytes do not
  const later = new Date(Date.now() + 60_000);
  fs.utimesSync(path.join(twoDir, X), later, later);
  two.noteWrite(path.join(twoDir, X));
  await settle();
  await two.idle();
  assert.equal(shaHere(twoDir, X), was);
  assert.ok(two.status().fetching?.[X], 'still on its way');
  assert.equal(two.status().locked, undefined, 'not a change here');
  two.stop();
  const rev = saved.rev;
  unlock();
  const back = copy(twoDir, 'two');
  await live(back, 'two with its key');
  await until(() => shaHere(twoDir, X) === sha(theirs), 'with the key their x arrives');
  await back.idle();
  assert.equal(saved.rev, rev, 'its older x never went up');
  back.stop();
});

test('a file held for the key that goes with bytes the room already names says no more that it waits', async () => {
  const [A, B] = ['media/twin.bin', 'media/twin-copy.bin'];
  const two = copy(twoDir, 'two');
  await live(two, 'two');
  await two.idle();
  const one = copy(oneDir, 'one');
  await live(one, 'one');
  await one.idle();
  lock();
  const twin = crypto.randomBytes(50_000);
  write(two, A, twin);
  const index = path.join(twoDir, 'library/media.json');
  const table = fs.existsSync(index) ? JSON.parse(fs.readFileSync(index, 'utf8')) : {};
  write(two, 'library/media.json', JSON.stringify({ ...table, twin: { path: A, bytes: twin.length, hash: sha(twin) } }, null, 2) + '\n');
  await until(() => entryAt(oneDir, A)?.upload?.state === 'locked', 'the other copy hears why');
  two.stop();
  // the same bytes reach the room under another name, from a device with the key
  unlock();
  write(one, B, twin);
  await until(() => roomSha(B) === sha(twin), 'the twin is in the room');
  await one.idle();
  lock();
  // two sends a with no upload: the room has those chunks
  const again = copy(twoDir, 'two');
  await live(again, 'two again, without its key');
  await until(() => roomSha(A) === sha(twin), 'a reaches the room');
  await until(() => entryAt(oneDir, A) !== undefined && entryAt(oneDir, A)?.upload === undefined, 'and its mark goes');
  await again.idle();
  await one.idle();
  again.stop();
  one.stop();
  unlock();
});

test('the files waiting for the key stay listed while a send names others', () => {
  lock();
  try {
    const wait = new KeyWait();
    const bytes = (n: number) => ({ $bytes: { size: n, sha256: `sha256-${'0'.repeat(64)}`, chunks: [] } });
    const kept = wait.hold(oneDir, [{ file: 'media/a.bin', path: [], value: bytes(1) }], ['media/a.bin'], {}, () => {});
    assert.deepEqual(kept, []);
    wait.hold(oneDir, [{ file: 'locales/en.json', path: [], value: '{}' }], ['locales/en.json'], {}, () => {});
    assert.deepEqual([...wait.files], ['media/a.bin'], 'still waiting');
    wait.stop();
  } finally {
    unlock();
  }
});

/** A file on its way over bytes `was` (FetchStamps.begin), as a fetch here begins it. */
function onWay(was: Buffer) {
  const dir = project({ 'media/f.bin': was });
  const fetching = new Map<string, Bytes>();
  const stamps = new FetchStamps();
  const want = { $bytes: { size: 1, sha256: `sha256-${'1'.repeat(64)}`, chunks: [] } };
  stamps.begin(dir, fetching, 'media/f.bin', want, { $bytes: { size: was.length, sha256: sha(was), chunks: [] } });
  return { dir, fetching, stamps, abs: path.join(dir, 'media/f.bin') };
}

test('a file on its way that cannot be read when looked at stays on its way until it can be, and nothing throws', () => {
  const { dir, fetching, stamps, abs } = onWay(crypto.randomBytes(1000));
  // another app writes a new version and holds it while it does: the stamp changed, the bytes cannot be read
  const free = busy(abs);
  try {
    fs.writeFileSync(abs, crypto.randomBytes(1200));
    // before, an unreadable file was taken as written over: the fetch ended and the next read sent it as removed
    assert.deepEqual(stamps.ended(dir, fetching, new Map(), {}), []);
    assert.equal(fetching.size, 1, 'still on its way');
    assert.ok(stamps.unsure.has('media/f.bin'), 'not put in place over it while it cannot be read');
  } finally {
    free();
  }
  // readable again, other bytes: written here, the fetch ends
  assert.deepEqual(stamps.ended(dir, fetching, new Map(), {}), ['media/f.bin']);
  assert.equal(stamps.unsure.size, 0);
});

test('a folder put in place of a file on its way ends the fetch: the file was removed here, not held', () => {
  const { dir, fetching, stamps, abs } = onWay(crypto.randomBytes(1000));
  fs.rmSync(abs);
  fs.mkdirSync(abs);
  assert.deepEqual(stamps.ended(dir, fetching, new Map(), {}), ['media/f.bin']);
  assert.equal(stamps.unsure.size, 0);
  assert.equal(fetching.size, 0);
});

test('a file here that cannot be read is never sent as removed, and goes as a change once it can be read', async () => {
  const [X, D] = ['media/busy.bin', 'locales/busy.json'];
  const one = copy(oneDir, 'one');
  await live(one, 'one');
  const a = crypto.randomBytes(40_000);
  write(one, X, a);
  write(one, D, '{ "a": "1" }\n');
  await until(() => roomSha(X) === sha(a) && JSON.stringify(saved.files[D] ?? '').includes('"1"'), 'both in the room');
  await one.idle();
  const from = applied.length;
  // another app writes both and holds them while it does: the copy sees new stamps and cannot read them
  const b = crypto.randomBytes(45_000);
  const freeX = busy(path.join(oneDir, X));
  const freeD = busy(path.join(oneDir, D));
  try {
    write(one, X, b);
    write(one, D, '{ "a": "2" }\n');
    await settle();
    await one.idle();
    // the room's answer to a change of this copy's to another file comes while they cannot be read: it never writes
    // the room's older versions over them (before, the document went back to "1" and the bytes to a)
    write(one, 'locales/side.json', '{ "n": "1" }\n');
    await until(() => JSON.stringify(saved.files['locales/side.json'] ?? '').includes('"n"'), 'the other file in the room');
    // the room saved it before its answer reaches the copy: wait for the answer, not only the copy's own work
    await until(() => one.status().rev === saved.rev, 'the answer applied here');
    await one.idle();
    assert.equal(readHeld(path.join(oneDir, D)).toString(), '{ "a": "2" }\n', 'the document here stays');
    assert.equal(sha(readHeld(path.join(oneDir, X))), sha(b), 'and so do the bytes');
    assert.ok(!landed(X, undefined, from) && !landed(D, undefined, from), 'never sent as removed');
    assert.equal(roomSha(X), sha(a), 'the room keeps its x');
    assert.ok(JSON.stringify(saved.files[D]).includes('"1"'), 'and its document');
  } finally {
    freeD(); // the last stub first: each puts back what was there before it
    freeX();
  }
  assert.equal(shaHere(oneDir, X), sha(b), 'the bytes here stay');
  // nothing touches them again: once they can be read they go, as any change here
  await until(() => roomSha(X) === sha(b), 'the new x reaches the room');
  await until(() => JSON.stringify(saved.files[D] ?? '').includes('"2"'), 'the new document reaches the room');
  assert.ok(!landed(X, undefined, from) && !landed(D, undefined, from));
  await one.idle();
  one.stop();
});

test('a file on its way replaced by other bytes of the same size and time is changed here, whatever the hash cache says', () => {
  const was = crypto.randomBytes(1000);
  const { dir, fetching, stamps, abs } = onWay(was);
  const t = new Date('2026-01-01T00:00:00Z');
  fs.utimesSync(abs, t, t);
  const st = fs.statSync(abs);
  const cache = { 'media/f.bin': { size: st.size, mtimeMs: st.mtimeMs, sha256: sha(was), chunks: [] } };
  stamps.ended(dir, fetching, new Map(), cache); // its new time: the same bytes, still on its way
  assert.equal(fetching.size, 1);
  // a tool writes another file and moves it into place, keeping the time: only the inode says it is another file
  fs.writeFileSync(abs + '.tmp', crypto.randomBytes(1000));
  fs.utimesSync(abs + '.tmp', t, t);
  fs.renameSync(abs + '.tmp', abs);
  assert.deepEqual(stamps.ended(dir, fetching, new Map(), cache), ['media/f.bin']);
});

test('a file moved while locked keeps its bytes in the room under its new name', async () => {
  const [X, M] = ['media/x.bin', 'media/moved.bin'];
  const two = copy(twoDir, 'two');
  await live(two, 'two');
  await two.idle();
  const was = saved.files[X];
  assert.ok(isBytes(was));
  lock();
  fs.renameSync(path.join(twoDir, X), path.join(twoDir, M));
  two.noteWrite(path.join(twoDir, X));
  two.noteWrite(path.join(twoDir, M));
  await until(() => saved.files[X] === undefined && isBytes(saved.files[M]), 'the move reaches the room whole');
  assert.deepEqual(saved.files[M], was, 'the same sealed chunks, under the new name');
  assert.equal(two.status().locked, undefined, 'nothing waits: the room has those bytes');
  two.stop();
  unlock();
  const one = copy(oneDir, 'one');
  await live(one, 'one');
  await until(() => shaHere(oneDir, M) === was.$bytes.sha256 && !fs.existsSync(path.join(oneDir, X)), 'the other copy has it moved');
  await one.idle();
  one.stop();
});

test('a file added while locked says so on its entry, so every copy shows why it is not there yet', async () => {
  const A = 'media/added.bin';
  const two = copy(twoDir, 'two');
  await live(two, 'two');
  await two.idle();
  const one = copy(oneDir, 'one');
  await live(one, 'one');
  await one.idle();
  lock();
  const added = crypto.randomBytes(60_000);
  write(two, A, added);
  // its entry in the media index, as an import writes it
  const index = path.join(twoDir, 'library/media.json');
  const table = fs.existsSync(index) ? JSON.parse(fs.readFileSync(index, 'utf8')) : {};
  write(two, 'library/media.json', JSON.stringify({ ...table, added: { path: A, bytes: added.length, hash: sha(added) } }, null, 2) + '\n');
  await until(() => entryAt(oneDir, A)?.upload?.state === 'locked', 'the other copy hears why');
  const st = mediaStateOf(oneDir, A);
  assert.equal(st.phase, 'elsewhere');
  assert.equal(st.only?.why, 'locked');
  assert.equal(roomSha(A), undefined, 'its bytes wait');
  unlock();
  await until(() => roomSha(A) === sha(added), 'with the key it goes');
  await until(() => entryAt(oneDir, A) !== undefined && entryAt(oneDir, A)?.upload === undefined, 'and the mark goes with it');
  await until(() => shaHere(oneDir, A) === sha(added), 'the other copy gets it');
  await one.idle();
  await two.idle();
  one.stop();
  two.stop();
});

test('seeded random locks, edits and restarts: no stale bytes or removal sent, nothing plain, and every copy ends the same', async () => {
  // a seed of its own: MOGA_SEED=<n> replays a run
  let seed = Number(process.env.MOGA_SEED ?? 2050) >>> 0;
  const rnd = (k: number) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % k;
  const FILES = ['media/a.bin', 'media/b.bin'];
  const versions = new Map<string, Buffer>(); // sha → bytes: every version anyone wrote
  const byTwo = new Set<string>();
  const removedHere = new Set<string>(); // files the person removed on two (until written there again)
  const unsent = new Map<string, string>(); // the person's last bytes of each file on two not yet in the room
  const fresh = () => {
    // seeded too, so MOGA_SEED replays the same bytes
    const n = 20_000 + rnd(60_000);
    const b = Buffer.alloc(n);
    for (let at = 0, k = rnd(1 << 30); at < n; at += 32, k++) crypto.createHash('sha256').update(`${k}`).digest().copy(b, at);
    versions.set(sha(b), b);
    return b;
  };
  let locked = false;
  let two = copy(twoDir, 'two');
  await live(two, 'two');
  sent.length = 0;
  const steps: string[] = [];
  const told = () => `seed ${process.env.MOGA_SEED ?? 2050}: ${steps.join(', ')}`;
  for (let i = 0; i < 30; i++) {
    const f = FILES[rnd(FILES.length)];
    const what = ['other-write', 'other-remove', 'edit', 'remove', 'lock', 'restart', 'restart'][rnd(7)];
    steps.push(`${what} ${f}`);
    if (what === 'other-write' || what === 'other-remove') {
      // the other device runs only with the key, while this one hears nothing of it
      hold('two');
      if (locked) unlock();
      const one = copy(oneDir, 'one');
      await live(one, 'one');
      await one.idle();
      if (what === 'other-write') {
        const b = fresh();
        write(one, f, b);
        await until(() => landed(f, (v) => isBytes(v) && v.$bytes.sha256 === sha(b)), 'the other device’s write reaches the room');
      } else if (fs.existsSync(path.join(oneDir, f))) {
        const from = applied.length;
        fs.rmSync(path.join(oneDir, f));
        one.noteWrite(path.join(oneDir, f));
        await until(() => landed(f, undefined, from), 'the other device’s removal reaches the room');
      }
      await one.idle();
      one.stop();
      if (locked) lock();
      release('two');
    } else if (what === 'edit') {
      // a file on its way here too: writing over it ends that fetch (Locked.tla EditEnds)
      const b = fresh();
      byTwo.add(sha(b));
      write(two, f, b);
      removedHere.delete(f);
      unsent.set(f, sha(b));
    } else if (what === 'remove' && fs.existsSync(path.join(twoDir, f)) && !two.status().fetching?.[f]) {
      fs.rmSync(path.join(twoDir, f));
      two.noteWrite(path.join(twoDir, f));
      removedHere.add(f);
      unsent.delete(f);
    } else if (what === 'lock') {
      if (locked) unlock();
      else lock();
      locked = !locked;
    } else if (what === 'restart') {
      two.stop();
      two = copy(twoDir, 'two');
      await live(two, 'two again');
    }
    await settle();
    await two.idle();
    for (const { tag, c } of sent.splice(0)) {
      if (tag !== 'two' || !FILES.includes(c.file)) continue;
      if ('value' in c && isBytes(c.value)) assert.ok(byTwo.has(c.value.$bytes.sha256), `two sent bytes it never wrote: ${told()}`);
      if ('value' in c && isBytes(c.value) && unsent.get(c.file) === c.value.$bytes.sha256) unsent.delete(c.file);
      if ('del' in c) assert.ok(removedHere.has(c.file), `two removed what the person never removed: ${told()}`);
    }
    for (const g of FILES) {
      const h = shaHere(twoDir, g);
      assert.ok(h === undefined || versions.has(h), `${g} on two is no version anyone wrote (empty or half): ${told()}`);
    }
    for (const [g, h] of unsent)
      if (roomSha(g) === h) unsent.delete(g);
      else assert.equal(shaHere(twoDir, g), h, `the person's ${g} on two was overwritten before it reached the room: ${told()}`);
  }
  // at the end, the key here and both copies started again: the same bytes everywhere
  if (locked) unlock();
  two.stop();
  two = copy(twoDir, 'two');
  await live(two, 'two at the end');
  const one = copy(oneDir, 'one');
  await live(one, 'one at the end');
  const same = () => FILES.every((g) => shaHere(twoDir, g) === roomSha(g) && shaHere(oneDir, g) === roomSha(g));
  for (let w = 0; w < 100 && !same(); w++) await new Promise((r) => setTimeout(r, 100));
  const where = () =>
    JSON.stringify(
      FILES.map((g) => [g, roomSha(g)?.slice(7, 15), shaHere(oneDir, g)?.slice(7, 15), shaHere(twoDir, g)?.slice(7, 15)]).concat([
        one.status() as never,
        two.status() as never,
      ]),
    );
  assert.ok(same(), `every copy as the room: ${told()} ${where()}`);
  for (const [g, h] of unsent) assert.equal(roomSha(g), h, `the person's ${g} never reached the room: ${told()}`);
  for (const b of versions.values()) assert.ok(!(await r2Holds(b)), 'nothing plain on the Hub');
  one.stop();
  two.stop();
});

test('the log of all this holds no key, recovery key, session, plaintext or private folder', () => {
  const text = JSON.stringify(log);
  for (const secret of [recovery, recovery.replace(/-/g, ''), Buffer.from(key).toString('base64url'), Buffer.from(key).toString('hex'), TOKEN, HOME])
    assert.ok(!text.includes(secret), 'a secret or private path in the log');
  for (const dir of [oneDir, twoDir, threeDir]) assert.ok(!text.includes(dir), 'a project folder in the log');
});
