// Live sync's media (docs/decisions/sync.md#media): a file's bytes go up to the Hub's chunks before the change that
// points at them, another copy fetches them and puts them in place whole, a deleted file's chunks are kept 30 days
// outside the quota, and a full space stops the upload and says so. Two copies (LiveSync) joined by a RoomCore in
// memory, against the Hub's Worker in this process (hub/local.ts) for the chunks.
import { ownQuota, seedPerson, seedSession } from '../hub/people.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../hub/local.ts';
import { chunkRow } from '../hub/ledger.ts';
import type { Env } from '../hub/worker.ts';
import { joinedAs, RoomCore, type FromRoom, type ToRoom } from '../hub/room.ts';
import { exportScopes, keepRoomBytes, spaceUsed as usage } from '../hub/space.ts';
import type { Applied, Files } from '../core/sync-patch.ts';
import { LiveSync, type Agreed, type MediaMover, type Socket } from '../ops/live-sync.ts';
import { adopt, hubMedia } from '../ops/live-sync.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { keepWithinBudget } from '../web/src/budget.ts';
import { hashFile, uploadFile } from '../ops/cloud.ts';
import { addLater, fetchLater, mediaLater } from '../ops/media-later.ts';
import { entryAt, idOf, setUpload } from '../ops/media-ids.ts';
import { mediaStateOf } from '../ops/media-state.ts';
import { thisDevice } from '../ops/device.ts';
import { checkGrain, picture, shaderFiles } from './shader-files.ts';
import { grainPreview, grainPng } from './shader-preview.ts';
import { manifestOf } from '../ops/cloud.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
process.env.MOGA_HUB_TOKEN = 'mh_user_ana.0000000000000000000000000000000000000000000000000000000000000000';
after(() => server.close());
await seedPerson(env, 'user_ana', 'Ana', null);
await seedSession(env, 'user_ana', 'mh_user_ana.0000000000000000000000000000000000000000000000000000000000000000');
const made = await fetch(`${url}/v1/projects`, {
  method: 'POST',
  headers: { authorization: 'Bearer mh_user_ana.0000000000000000000000000000000000000000000000000000000000000000', 'content-type': 'application/json' },
  body: JSON.stringify({ name: 'Synced' }),
});
const ROOM = ((await made.json()) as { id: string }).id;

const tick = () => new Promise((r) => setTimeout(r, 5));
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 400 && !ok(); i++) await tick();
  assert.ok(ok(), what);
}

/** The room in memory, keeping its media's chunks in the Hub's table as the Durable Object does. */
function memoryRoom() {
  let saved = { rev: 0, owner: null as string | null, files: {} as Files };
  let log: Applied[] = [];
  const core = new RoomCore({
    load: async () => structuredClone(saved),
    save: async (rev, o, files, applied) => {
      saved = { rev, owner: o, files: { ...saved.files, ...files } };
      for (const [k, v] of Object.entries(files)) if (v === undefined) delete saved.files[k];
      if (applied) log.push(structuredClone(applied));
    },
    since: async (rev) => log.filter((a) => a.rev > rev),
    bytes: (added, gone) => keepRoomBytes(env, ROOM, 'user_ana', added, gone),
  });
  const joined = new Set<Socket>();
  let chain = Promise.resolve();
  let n = 0;
  return (): Socket => {
    const id = `c${++n}`;
    let name = id;
    const s: Socket = {
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      close: () => void joined.delete(s),
      send: (text) => {
        const m = JSON.parse(text) as ToRoom;
        chain = chain.then(async () => {
          const out = await core.receive(m.t === 'hello' ? id : name, { id: 'user_ana', admin: false }, m);
          if (m.t === 'hello') name = joinedAs(out) ?? id;
          if (m.t === 'hello') joined.add(s);
          for (const { to, msg } of out)
            for (const x of to === 'all' ? [...joined] : [s]) setTimeout(() => x.onmessage?.({ data: JSON.stringify(msg satisfies FromRoom) }), 0);
        });
      },
    };
    setTimeout(() => s.onopen?.(), 0);
    return s;
  };
}

/** Each copy's mover as the app builds it (ops/live-sync.ts): room in the space first (sync.md#media-quota), a
 * refusal written on the file's entry so the other copies say where it is, then the chunks. */
const mover = (s: () => LiveSync) =>
  hubMedia(ROOM, async (rel, u) => {
    if (setUpload(s().dir, rel, u)) s().noteWrite(path.join(s().dir, 'library', 'media.json'));
  });
function project(files: Record<string, string | Buffer>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-media-'));
  for (const [f, v] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), v);
  }
  return dir;
}
const connect = memoryRoom();
const one: LiveSync = new LiveSync(project({ 'moga.json': '{"name":"P"}\n' }), ROOM, { token: () => 'x', connect, gather: 0, media: mover(() => one) }).start();
await until(() => one.status().state === 'live', 'the first copy starts the room');
const two: LiveSync = new LiveSync(project({}), ROOM, { token: () => 'x', connect, gather: 0, media: mover(() => two) }).start();
await until(() => two.status().state === 'live', 'the second joins');
after(() => {
  one.stop();
  two.stop();
});
const clip = crypto.randomBytes(300_000);
const write = (s: LiveSync, f: string, b: Buffer) => {
  fs.mkdirSync(path.dirname(path.join(s.dir, f)), { recursive: true });
  fs.writeFileSync(path.join(s.dir, f), b);
  s.noteWrite(path.join(s.dir, f));
};
const has = (s: LiveSync, f: string) => fs.existsSync(path.join(s.dir, f));
/** The chunks the owner's space keeps for the room's files now, and how many spaces the chunk ledger says hold one. */
const roomChunks = async () => (await exportScopes(env, 'user_ana', [`r:${ROOM}`]))[`r:${ROOM}`] ?? [];
const sizeAndSpaces = async (hash: string) => {
  const r = await chunkRow(env, hash);
  return r && { size: r.size, spaces: r.spaces };
};
const holders = async (hash: string) => (await chunkRow(env, hash))?.spaces;

test('a file added in one copy is uploaded, then fetched by the other and put in place whole', async () => {
  write(one, 'media/clip.mp4', clip);
  await until(() => has(two, 'media/clip.mp4'), 'the other copy has the file');
  await two.idle();
  assert.ok(fs.readFileSync(path.join(two.dir, 'media/clip.mp4')).equals(clip));
  assert.equal(two.status().fetching, undefined);
  assert.ok(!fs.readdirSync(path.join(two.dir, 'media')).some((f) => f.endsWith('.partial')));
  const rows = await roomChunks();
  assert.equal(rows.length, 1);
  assert.equal(await holders(rows[0]!.hash), 1, 'D1 counts the one space holding it');
  assert.ok((await usage(env, 'user_ana')) >= clip.length, "the room's media counts in the owner's space");
});

test('the same file sent again sends no chunk: an upload cut off resumes at the next one', async () => {
  const f = { size: clip.length, sha256: '', chunks: [] as string[] };
  const { hashFile } = await import('../ops/cloud.ts');
  Object.assign(f, hashFile(path.join(one.dir, 'media/clip.mp4'), 'media/clip.mp4', {}));
  assert.deepEqual(await uploadFile(path.join(one.dir, 'media/clip.mp4'), 'media/clip.mp4', f), { sent: 0, bytes: 0 });
});

test('a deleted file goes in every copy; its chunks are kept 30 days outside the quota, still readable', async () => {
  const before = await usage(env, 'user_ana');
  const [kept] = await roomChunks();
  fs.rmSync(path.join(one.dir, 'media/clip.mp4'));
  one.noteWrite(path.join(one.dir, 'media/clip.mp4'));
  await until(() => !has(two, 'media/clip.mp4'), 'gone in the other copy');
  assert.equal((await roomChunks()).length, 0, 'no file of the room points at it');
  assert.equal(await holders(kept!.hash), 1, 'still held: the sweep leaves it');
  assert.equal(await usage(env, 'user_ana'), before - clip.length, 'outside the quota');
  const r = await fetch(`${url}/v1/chunks/${kept!.hash}?project=${ROOM}`, {
    headers: { authorization: 'Bearer mh_user_ana.0000000000000000000000000000000000000000000000000000000000000000' },
  });
  assert.equal(r.status, 200, 'the owner can still bring it back');
});

test('project fonts use the same Hub chunks and release their space on deletion from the peer', async () => {
  const before = await usage(env, 'user_ana');
  const font = 'fonts/emoji.ttf';
  const sheet = 'fonts/fonts.css';
  const bytes = fs.readFileSync(path.join(import.meta.dirname, '../engine/fixture/fonts/noto-color-emoji-subset.ttf'));
  write(one, font, bytes);
  write(one, sheet, Buffer.from('@font-face { font-family: "Emoji"; src: url("emoji.ttf"); }'));
  await until(() => has(two, sheet) && has(two, font), 'the peer has the sheet and the face');
  await two.idle();
  assert.deepEqual(fs.readFileSync(path.join(two.dir, font)), bytes);
  assert.equal(await usage(env, 'user_ana'), before + bytes.length);
  for (const file of [font, sheet]) fs.unlinkSync(path.join(two.dir, file));
  two.noteWrite(path.join(two.dir, 'fonts'));
  await until(() => !has(one, sheet) && !has(one, font), 'the author receives the deletion');
  assert.equal(await usage(env, 'user_ana'), before);
});

test('a full space stops the upload, says so, and sends nothing the other copy could not fetch', async () => {
  await ownQuota(env, 'user_ana', 0);
  write(one, 'media/big.mp4', crypto.randomBytes(50_000));
  await until(() => one.status().full === 'media/big.mp4', 'says the space is full');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(has(two, 'media/big.mp4'), false);
  await ownQuota(env, 'user_ana', null);
  fs.rmSync(path.join(one.dir, 'media/big.mp4'));
  one.noteWrite(path.join(one.dir, 'media/big.mp4'));
});

test('a file bigger than the room left is refused before its first chunk, and the space stays within its quota', async () => {
  const used = await usage(env, 'user_ana');
  await ownQuota(env, 'user_ana', used + 100_000);
  const big = crypto.randomBytes(250_000);
  const hash = 'sha256-' + crypto.createHash('sha256').update(big).digest('hex');
  fs.mkdirSync(path.join(one.dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(one.dir, 'media/too-big.mp4'), big);
  idOf(one.dir, 'media/too-big.mp4'); // the Studio gives an imported file its entry
  one.noteWrite(path.join(one.dir, 'library', 'media.json'));
  one.noteWrite(path.join(one.dir, 'media/too-big.mp4'));
  await until(() => one.status().full === 'media/too-big.mp4', 'says the space is full');
  // the refusal rides on the file's entry: the other copy knows the file is only on that device, and why
  await until(() => entryAt(two.dir, 'media/too-big.mp4')?.upload?.state === 'over-quota', 'the other copy hears the refusal');
  const said = entryAt(two.dir, 'media/too-big.mp4')!.upload!;
  assert.equal(said.device, thisDevice().name);
  assert.ok((said.need ?? 0) > 0, 'with how much more room it needs');
  assert.equal(mediaStateOf(two.dir, 'media/too-big.mp4').phase, 'elsewhere');
  const row = await chunkRow(env, hash);
  assert.ok(!row?.size, 'not one chunk of it was sent');
  assert.equal(await usage(env, 'user_ana'), used, `nothing taken: ${used} then ${await usage(env, 'user_ana')}`);
  assert.equal(has(two, 'media/too-big.mp4'), false);
  // room comes: the copy reserves again (its 30 s retry, brought forward here), the entry stops saying so, and the
  // file goes up whole
  await ownQuota(env, 'user_ana', null);
  one.noteWrite(path.join(one.dir, 'media/too-big.mp4'));
  await until(() => has(two, 'media/too-big.mp4'), 'the file arrives once there is room');
  await until(() => entryAt(two.dir, 'media/too-big.mp4')?.upload === undefined, 'and its entry no longer says it is only on one device');
  fs.rmSync(path.join(one.dir, 'media/too-big.mp4'));
  one.noteWrite(path.join(one.dir, 'media/too-big.mp4'));
});

test("a reservation holds its chunks before they come (the sweep leaves them, chunks/missing still lists them); the room's link lets it go", async () => {
  const bytes = crypto.randomBytes(20_000);
  const sha = 'sha256-' + crypto.createHash('sha256').update(bytes).digest('hex');
  const auth = { authorization: 'Bearer mh_user_ana.0000000000000000000000000000000000000000000000000000000000000000', 'content-type': 'application/json' };
  const r = await fetch(`${url}/v1/projects/${ROOM}/reserve`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ sha256: sha, size: bytes.length, chunks: [sha] }),
  });
  assert.equal(r.status, 200, await r.text());
  assert.deepEqual(await sizeAndSpaces(sha), { size: 0, spaces: 1 }, 'held before it came');
  const lacks = (await (await fetch(`${url}/v1/chunks/missing`, { method: 'POST', headers: auth, body: JSON.stringify({ hashes: [sha] }) })).json()) as {
    missing: string[];
  };
  assert.deepEqual(lacks.missing, [sha]);
  write(one, 'media/reserved.mp4', bytes);
  await until(() => has(two, 'media/reserved.mp4'), 'the other copy gets it');
  assert.deepEqual(await sizeAndSpaces(sha), { size: bytes.length, spaces: 1 });
  assert.deepEqual(await exportScopes(env, 'user_ana', [`u:${ROOM}:${sha}`]), {}, 'the reservation is let go once the room links the file');
});

test("an edit does not wait on a large file's upload: the other copy has the edit, shows the file coming from that device, then gets it", async () => {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  const media = mover(() => mac);
  const slow: MediaMover = {
    ...media,
    upload: async (abs, rel, f, progress) => {
      progress(f.size / 2, f.size);
      await gate;
      await media.upload(abs, rel, f, progress);
    },
  };
  const mac: LiveSync = new LiveSync(project({}), ROOM, { token: () => 'x', connect, gather: 0, media: slow, device: { id: 'mac', name: 'MacBook' } }).start();
  await until(() => mac.status().state === 'live' && has(mac, 'moga.json'), 'a third copy joins');
  const film = crypto.randomBytes(200_000);
  fs.mkdirSync(path.join(mac.dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(mac.dir, 'compositions/c.json'), '{"uses":"media/film.mp4"}\n');
  write(mac, 'media/film.mp4', film);
  mac.noteWrite(path.join(mac.dir, 'compositions/c.json'));
  await until(() => has(two, 'compositions/c.json'), 'the edit came ahead of the file');
  await until(() => !!two.status().incoming?.['media/film.mp4'], "the file's upload is heard");
  assert.equal(has(two, 'media/film.mp4'), false);
  assert.deepEqual(two.status().incoming?.['media/film.mp4'], { done: film.length / 2, total: film.length, name: 'MacBook' });
  open();
  await until(() => has(two, 'media/film.mp4'), 'then the file');
  await two.idle();
  assert.ok(fs.readFileSync(path.join(two.dir, 'media/film.mp4')).equals(film));
  assert.equal(two.status().incoming, undefined);
  mac.stop();
});

test('a lazy copy (the web version) leaves media in the cloud, never takes them for deleted, and brings one when asked', async () => {
  const late = crypto.randomBytes(120_000);
  write(one, 'media/late.mp4', late);
  await until(() => has(two, 'media/late.mp4'), 'a file every copy has');
  const commits: unknown[] = [];
  const tab: LiveSync = new LiveSync(project({}), ROOM, {
    token: () => 'x',
    connect,
    gather: 0,
    media: { ...mover(() => tab), lazy: true },
    commit: (f) => commits.push(f),
  }).start();
  await until(() => tab.status().state === 'live' && has(tab, 'moga.json'), 'the tab joins');
  await tab.idle();
  assert.equal(has(tab, 'media/late.mp4'), false, 'not fetched');
  assert.equal(tab.status().away?.['media/late.mp4'], late.length);
  // an edit in the tab sends the edit, not the media's removal
  fs.writeFileSync(path.join(tab.dir, 'moga.json'), '{"name":"Q"}\n');
  tab.noteWrite(path.join(tab.dir, 'moga.json'));
  await until(() => fs.readFileSync(path.join(one.dir, 'moga.json'), 'utf8').includes('"Q"'), 'the edit arrives');
  assert.ok(has(one, 'media/late.mp4'), 'the media stays everywhere');
  const before = commits.length;
  assert.equal(await tab.bring('media/late.mp4'), true);
  assert.ok(fs.readFileSync(path.join(tab.dir, 'media/late.mp4')).equals(late));
  assert.equal(tab.status().away?.['media/late.mp4'], undefined);
  assert.equal(commits.length, before, 'a file brought changes nothing in the project');
  // short of storage, the tab lets the file go again: the cloud has these very bytes; a copy that keeps every file never does
  assert.equal(await one.evict('media/late.mp4'), false);
  fs.writeFileSync(path.join(tab.dir, 'media/late.mp4'), crypto.randomBytes(1000));
  assert.equal(await tab.evict('media/late.mp4'), false, 'bytes the cloud does not have stay');
  fs.writeFileSync(path.join(tab.dir, 'media/late.mp4'), late);
  assert.equal(await tab.evict('media/late.mp4'), true);
  assert.equal(has(tab, 'media/late.mp4'), false);
  assert.equal(tab.status().away?.['media/late.mp4'], late.length);
  fs.writeFileSync(path.join(tab.dir, 'moga.json'), '{"name":"R"}\n');
  tab.noteWrite(path.join(tab.dir, 'moga.json'));
  await until(() => fs.readFileSync(path.join(one.dir, 'moga.json'), 'utf8').includes('"R"'), 'the next edit arrives');
  assert.ok(has(one, 'media/late.mp4'), 'letting it go here removes it nowhere');
  assert.equal(await tab.bring('media/late.mp4'), true);
  assert.ok(fs.readFileSync(path.join(tab.dir, 'media/late.mp4')).equals(late));
  tab.stop();
});

test('short of storage, a lazy copy lets go of the media read least lately, which the library lists as in the cloud', async () => {
  const old = crypto.randomBytes(1_200_000);
  const recent = crypto.randomBytes(1_100_000);
  write(one, 'media/old.wav', old);
  write(one, 'media/recent.wav', recent);
  write(one, 'media/small.wav', crypto.randomBytes(10_000));
  await until(() => has(two, 'media/recent.wav') && has(two, 'media/old.wav'), 'every copy has them');
  const tab: LiveSync = new LiveSync(project({}), ROOM, { token: () => 'x', connect, gather: 0, media: { ...mover(() => tab), lazy: true } }).start();
  const forget = adopt(tab.dir, tab);
  await until(() => tab.status().state === 'live' && has(tab, 'moga.json'), 'the tab joins');
  for (const f of ['media/old.wav', 'media/recent.wav', 'media/small.wav']) assert.equal(await tab.bring(f), true);
  const day = Date.now() / 1000 - 86400;
  fs.utimesSync(path.join(tab.dir, 'media/old.wav'), day, day);
  // 1.5 MB past the budget: the file read least lately (1.2 MB) is not enough, so the next goes too; a small one stays
  const quota = 10_000_000;
  const estimate = async () => ({ quota, usage: quota * 0.6 + 1_500_000 });
  // frames go before media: with enough of them to let go, no media does
  const asked: number[] = [];
  const frames = async (_most: number, over: number) => (asked.push(over), 0);
  assert.deepEqual(await keepWithinBudget({ frames: async (_most, over) => over, estimate, recentMs: 0 }), []);
  const gone = await keepWithinBudget({ frames, estimate, recentMs: 0 });
  assert.deepEqual(asked, [1_500_000]);
  assert.deepEqual(
    gone.map((g) => path.relative(tab.dir, g).split(path.sep).join('/')),
    ['media/old.wav', 'media/recent.wav'],
  );
  assert.ok(has(tab, 'media/small.wav'));
  assert.equal(has(tab, 'media/old.wav'), false);
  const rows = (await registry.run('browse', { kind: ['media'] }, createContext(tab.dir))) as { items: { name: string; cloud?: true; missing?: unknown }[] };
  const cloud = rows.items.filter((r) => r.cloud).map((r) => r.name);
  assert.deepEqual(cloud.sort(), ['media/old.wav', 'media/recent.wav']);
  assert.equal(
    rows.items.some((r) => r.missing),
    false,
    'none is missing',
  );
  // within the budget nothing goes, nor a file read lately
  assert.deepEqual(await keepWithinBudget({ frames, estimate: async () => ({ quota, usage: 1000 }), recentMs: 0 }), []);
  assert.equal(await tab.bring('media/old.wav'), true);
  assert.ok(fs.readFileSync(path.join(tab.dir, 'media/old.wav')).equals(old));
  assert.deepEqual(await keepWithinBudget({ frames, estimate }), [], 'the files left were read lately');
  forget();
  tab.stop();
});

test('a copy opened before its media (media-later.ts) never sends them as removed, lets them come, and drops one the room replaced', async () => {
  const film = crypto.randomBytes(280_000);
  const keep = crypto.randomBytes(260_000);
  write(one, 'media/film.mp4', film);
  write(one, 'media/keep.mp4', keep);
  await until(() => has(two, 'media/film.mp4') && has(two, 'media/keep.mp4'), 'both files are in the room');
  // a folder opened from the cloud with its documents only (cloud_open later): its media listed as coming
  const dir = project({ 'moga.json': fs.readFileSync(path.join(one.dir, 'moga.json')) });
  const cache = {};
  const from = (rel: string) => {
    const f = hashFile(path.join(one.dir, rel), rel, cache);
    return { path: rel, size: f.size, from: { cloud: ROOM, hub: url, sha256: f.sha256, chunks: f.chunks } };
  };
  addLater(dir, [from('media/film.mp4'), from('media/keep.mp4')]);
  const fetched: string[] = [];
  const base = mover(() => three);
  const three: LiveSync = new LiveSync(dir, ROOM, {
    token: () => 'x',
    connect,
    gather: 0,
    media: { ...base, fetch: (rel, f, into, p) => (fetched.push(rel), base.fetch(rel, f, into, p)) },
  }).start();
  await until(() => three.status().state === 'live', 'it joins');
  await three.idle();
  assert.deepEqual(
    fetched.filter((f) => f === 'media/film.mp4' || f === 'media/keep.mp4'),
    [],
    'live sync leaves them to the list: no second download',
  );
  // an edit here sends the edit, not the media's removal
  fs.writeFileSync(path.join(dir, 'moga.json'), '{"name":"R"}\n');
  three.noteWrite(path.join(dir, 'moga.json'));
  await until(() => fs.readFileSync(path.join(one.dir, 'moga.json'), 'utf8').includes('"R"'), 'the edit arrives');
  await one.idle();
  assert.ok(has(one, 'media/film.mp4') && has(one, 'media/keep.mp4'), 'the media stay everywhere');
  // another copy replaces one before it came: that one comes from the room, and the list no longer brings the old one
  const film2 = crypto.randomBytes(240_000);
  write(one, 'media/film.mp4', film2);
  await until(() => has(three, 'media/film.mp4'), 'the new version comes through live sync');
  assert.deepEqual(
    mediaLater(dir).map((x) => x.path),
    ['media/keep.mp4'],
  );
  assert.deepEqual(await fetchLater(dir), [{ kind: 'video', name: 'keep.mp4', path: 'media/keep.mp4' }]);
  assert.ok(fs.readFileSync(path.join(dir, 'media/film.mp4')).equals(film2));
  assert.ok(fs.readFileSync(path.join(dir, 'media/keep.mp4')).equals(keep));
  await three.idle();
  assert.ok(fs.readFileSync(path.join(one.dir, 'media/keep.mp4')).equals(keep), 'what came changed nothing in the room');
  three.stop();
});

test('two copies bringing in different files with the same name at once each keep their own file under its own id', async () => {
  const a = crypto.randomBytes(2_000);
  const b = crypto.randomBytes(3_000);
  fs.mkdirSync(path.join(one.dir, 'media/a'), { recursive: true });
  fs.mkdirSync(path.join(two.dir, 'media/b'), { recursive: true });
  fs.writeFileSync(path.join(one.dir, 'media/a/logo.png'), a);
  fs.writeFileSync(path.join(two.dir, 'media/b/logo.png'), b);
  // each copy names its file before it hears of the other's
  const ids = [idOf(one.dir, 'media/a/logo.png'), idOf(two.dir, 'media/b/logo.png')];
  for (const s of [one, two]) s.noteWrite(path.join(s.dir, 'library', 'media.json'));
  one.noteWrite(path.join(one.dir, 'media/a/logo.png'));
  two.noteWrite(path.join(two.dir, 'media/b/logo.png'));
  await until(() => has(one, 'media/b/logo.png') && has(two, 'media/a/logo.png'), 'each copy has both files');
  await one.idle();
  await two.idle();
  const table = (s: LiveSync) => JSON.parse(fs.readFileSync(path.join(s.dir, 'library/media.json'), 'utf8')) as Record<string, { path: string }>;
  assert.deepEqual(table(one), table(two), 'both copies end with the same table');
  const paths = Object.values(table(one)).map((e) => e.path);
  assert.ok(paths.includes('media/a/logo.png') && paths.includes('media/b/logo.png'), `both files have an id: ${JSON.stringify(table(one))} (named ${ids})`);
});

test('a shader picture travels in private saves and between copies through update and deletion', async (t) => {
  const png = grainPng(42);
  for (const [rel, src] of Object.entries(shaderFiles)) write(one, rel, Buffer.from(src));
  write(one, picture, png);
  const paths = [...Object.keys(shaderFiles), picture];
  const saved = manifestOf(one.dir, 'P').manifest.files;
  for (const rel of paths) assert.ok(saved[rel], rel);
  await until(() => paths.every((rel) => has(two, rel)), 'shader and picture arrive');
  await checkGrain(two.dir, png);
  const livePreview = await grainPreview(t, two.dir);
  await livePreview(png);
  const dir = project({});
  let agreed: Agreed | undefined;
  const reconnect = () => {
    const copy: LiveSync = new LiveSync(dir, ROOM, {
      token: () => 'x',
      connect,
      gather: 0,
      agreed,
      onAgreed: (a) => (agreed = structuredClone(a)),
      media: mover(() => copy),
    }).start();
    return copy;
  };
  const offline = reconnect();
  let preview: Awaited<ReturnType<typeof grainPreview>>;
  try {
    await until(() => paths.every((rel) => has(offline, rel)), 'a fresh copy has the shader');
    await offline.idle();
    preview = await grainPreview(t, dir);
    await preview(png);
  } finally {
    offline.stop();
  }
  const newer = grainPng(125);
  write(two, picture, newer);
  await until(() => fs.readFileSync(path.join(one.dir, picture)).equals(newer), 'picture updated');
  await checkGrain(one.dir, newer);
  await livePreview(newer);
  assert.ok(agreed);
  await preview(png);
  const online = reconnect();
  try {
    await until(() => has(online, picture) && fs.readFileSync(path.join(dir, picture)).equals(newer), 'reconnected copy has the update');
    await checkGrain(dir, newer);
    await preview(newer);
  } finally {
    online.stop();
  }
  fs.unlinkSync(path.join(one.dir, picture));
  one.noteWrite(path.join(one.dir, picture));
  await until(() => !has(two, picture), 'picture deleted');
  await livePreview(null);
  await preview(newer);
  const restored = reconnect();
  try {
    await until(() => !has(restored, picture), 'deletion reaches reconnected copy');
    await preview(null);
  } finally {
    restored.stop();
  }
  for (const rel of Object.keys(shaderFiles)) {
    fs.unlinkSync(path.join(one.dir, rel));
    one.noteWrite(path.join(one.dir, rel));
  }
  await until(() => paths.every((rel) => !has(two, rel)), 'shader and picture removed');
});
