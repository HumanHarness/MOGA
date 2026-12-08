// The Hub's own encryption of what R2 and its rooms keep (hub/at-rest.ts): a copy of the bucket or of a room's storage
// reads as noise, the Hub reads it all back the same (whole or a range), and what it kept before the key still reads.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, memorySql, r2, serve } from '../hub/local.ts';
import { seedPerson, seedSession } from '../hub/people.ts';
import { type Env } from '../hub/worker.ts';
import { checkKey, dataKeys, keyId, sealedR2, sealedStorage, type ChunkKeys } from '../hub/at-rest.ts';
import { chunkRow, LedgerCore, SHARDS, type ChunkKey } from '../hub/ledger.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const KEY = crypto.randomBytes(32).toString('base64');
const K = { now: KEY, old: [] };
const fresh = () => crypto.randomBytes(32).toString('base64');
const bytesOf = async (o: { arrayBuffer(): Promise<ArrayBuffer> } | null) => new Uint8Array(await o!.arrayBuffer());

test('a key shorter than 32 characters is refused, and none means R2 as it is', () => {
  assert.throws(() => checkKey('short'), /too short/);
  assert.equal(checkKey(undefined), null);
  const bucket = r2();
  assert.equal(sealedR2(bucket, null), bucket);
});

test('R2 keeps noise of the same size, and every whole or ranged read gives the bytes back', async () => {
  const bucket = r2();
  const blobs = sealedR2(bucket, K);
  const plain = crypto.randomBytes(1000 + 7);
  await blobs.put('chunks/abc', plain, { httpMetadata: { contentType: 'application/octet-stream' } });
  const kept = bucket.raw('chunks/abc')!;
  assert.equal(kept.length, plain.length, 'CTR keeps the size, so quotas and ranges stay as they are');
  assert.notDeepEqual(Buffer.from(kept), plain);
  assert.equal(Buffer.from(kept).indexOf(plain.subarray(0, 16)), -1);
  assert.deepEqual(Buffer.from(await bytesOf(await blobs.get('chunks/abc'))), plain);
  for (const [offset, length] of [
    [0, 1],
    [1, 15],
    [15, 2],
    [16, 16],
    [17, 500],
    [999, 8],
    [500, undefined],
  ] as const) {
    const got = await bytesOf(await blobs.get('chunks/abc', { range: { offset, length } }));
    assert.deepEqual(Buffer.from(got), plain.subarray(offset, length === undefined ? undefined : offset + length), `range ${offset}+${length}`);
  }
  // the same bytes written twice keep their key (dedup) but not the same noise: each write has its own nonce
  await blobs.put('chunks/abc', plain);
  assert.notDeepEqual(Buffer.from(bucket.raw('chunks/abc')!), Buffer.from(kept));
});

test('a streamed read is opened as it streams, in pieces of any size', async () => {
  const bucket = r2();
  const plain = crypto.randomBytes(5000);
  await sealedR2(bucket, K).put('k', plain);
  // R2 on Cloudflare hands a body over as a stream, in pieces that keep no block boundary
  const streaming = {
    ...bucket,
    get: async (k: string, o?: { range?: { offset: number; length?: number } }) => {
      const got = await bucket.get(k, o);
      if (!got) return null;
      const all = new Uint8Array(await got.arrayBuffer());
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          for (let i = 0; i < all.length; i += 37) c.enqueue(all.slice(i, i + 37));
          c.close();
        },
      });
      return { ...got, body, arrayBuffer: async () => all.buffer };
    },
  };
  const blobs = sealedR2(streaming, K);
  for (const range of [undefined, { offset: 3, length: 4000 }, { offset: 4990 }]) {
    const o = await blobs.get('k', range ? { range } : undefined);
    const got = new Uint8Array(await new Response(o!.body).arrayBuffer());
    const from = range?.offset ?? 0;
    assert.deepEqual(Buffer.from(got), plain.subarray(from, range?.length === undefined ? undefined : from + range.length));
  }
});

test('what R2 kept before the key reads as it is, until sealOld seals it; another key is refused', async () => {
  const bucket = r2();
  const old = crypto.randomBytes(100);
  await bucket.put('covers/p/x.webp', old);
  const blobs = sealedR2(bucket, K);
  assert.deepEqual(Buffer.from(await bytesOf(await blobs.get('covers/p/x.webp'))), old);
  assert.deepEqual(Buffer.from(await bytesOf(await blobs.get('covers/p/x.webp', { range: { offset: 5, length: 10 } }))), old.subarray(5, 15));
  assert.equal(await blobs.sealOld!(['covers/p/x.webp', 'covers/p/gone.webp']), 1);
  assert.notDeepEqual(Buffer.from(bucket.raw('covers/p/x.webp')!), old);
  assert.deepEqual(Buffer.from(await bytesOf(await blobs.get('covers/p/x.webp'))), old);
  assert.equal(await blobs.sealOld!(['covers/p/x.webp']), 0, 'sealed once');
  const other = sealedR2(bucket, { now: fresh(), old: [] });
  const kid = await keyId(KEY);
  await assert.rejects(other.get('covers/p/x.webp'), new RegExp(`another HUB_DATA_KEY \\(${kid}\\)`));
});

test("a room's project, change log and asks are sealed, each bound to its key; its name and revision are not", async () => {
  const data = new Map<string, unknown>();
  const raw = {
    get: async (k: string) => data.get(k),
    list: async (o: { prefix: string }) => new Map([...data.entries()].filter(([k]) => k.startsWith(o.prefix)).sort(([a], [b]) => (a < b ? -1 : 1))),
    put: async (e: Record<string, unknown>) => void Object.entries(e).forEach(([k, v]) => data.set(k, v)),
    delete: async (ks: string[]) => ks.filter((k) => data.delete(k)).length,
    deleteAll: async () => data.clear(),
  };
  // a room from before the key
  data.set('f:old.json', { kept: 'plain' });
  const s = sealedStorage(raw as never as Parameters<typeof sealedStorage>[0], K);
  await s.put({ name: 'pj1', rev: 3, 'f:moga.json': { title: '秘密的项目' }, 'l:000003': { rev: 3 }, 'a:x': { input: { text: 'hi' } } });
  assert.equal(data.get('name'), 'pj1');
  assert.equal(data.get('rev'), 3);
  assert.ok(!JSON.stringify([...data.values()]).includes('秘密'), 'the project is not in the storage as text');
  assert.deepEqual(await s.get('f:moga.json'), { title: '秘密的项目' });
  const files = await s.list<unknown>({ prefix: 'f:' });
  assert.deepEqual(Object.fromEntries(files), { 'f:moga.json': { title: '秘密的项目' }, 'f:old.json': { kept: 'plain' } });
  assert.equal((data.get('f:old.json') as { moga_sealed?: number }).moga_sealed, 1, 'a plain value is sealed the first time it is read');
  // a value moved under another key does not open
  data.set('f:other.json', data.get('f:moga.json'));
  await assert.rejects(s.get('f:other.json'));
});

test('a Hub with HUB_DATA_KEY seals what a cloud save sends, serves it back, and MOGA seals what it kept before', async () => {
  process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  const bucket = r2();
  const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'secret', HUB_DATA_KEY: KEY };
  const { server, url } = await serve(env);
  after(() => server.close());
  process.env.MOGA_HUB_URL = url;
  const ana = `mh_user_ana.${'0'.repeat(64)}`;
  await seedPerson(env, 'user_ana', 'Ana', null);
  await seedSession(env, 'user_ana', ana, false);
  process.env.MOGA_HUB_TOKEN = ana;
  // something R2 kept before the Hub had its key
  await bucket.put('feedback/old/a.txt', new TextEncoder().encode('kept before'));

  const dir = tmpProject();
  fs.writeFileSync(path.join(dir, 'notes.md'), 'a secret note');
  const saved = (await registry.run('cloud_save', {}, createContext(dir))) as { project: string };
  for (const k of bucket.keys().filter((k) => k.startsWith('chunks/') || k.startsWith('snapshots/'))) {
    assert.ok(!Buffer.from(bucket.raw(k)!).includes('secret note') && !Buffer.from(bucket.raw(k)!).includes('notes.md'), `${k} is sealed`);
  }
  const opened = (await registry.run('cloud_open', { id: saved.project, name: 'opened' }, createContext(dir))) as { dir: string };
  assert.equal(fs.readFileSync(path.join(opened.dir, 'notes.md'), 'utf8'), 'a secret note');

  const seal = (q = '') => fetch(`${url}/v1/admin/seal-blobs${q}`, { method: 'POST', headers: { authorization: `Bearer ${ana}` } });
  assert.equal((await seal()).status, 403, 'only MOGA');
  const asMoga = { method: 'POST', headers: { authorization: 'Bearer secret' } };
  let cursor: string | null = '';
  let sealed = 0;
  do {
    const r = (await (await fetch(`${url}/v1/admin/seal-blobs?limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, asMoga)).json()) as {
      sealed: number;
      cursor: string | null;
    };
    sealed += r.sealed;
    cursor = r.cursor;
  } while (cursor);
  assert.equal(sealed, 1, 'only what was kept before is sealed again');
  assert.ok(!Buffer.from(bucket.raw('feedback/old/a.txt')!).includes('kept before'));

  // every chunk's data key is in the ledger
  const chunkKeys = bucket.keys().filter((k) => k.startsWith('chunks/'));
  assert.ok(chunkKeys.length > 0);
  for (const k of chunkKeys) {
    const row = await chunkRow(env, `sha256-${k.slice(7)}`);
    assert.equal(row?.kid, await keyId(KEY), `${k}'s key is in the ledger`);
  }

  // the Hub's key changes: the chunks' data keys are wrapped again in the ledger, and no chunk is written again
  const before = new Map(chunkKeys.map((k) => [k, Buffer.from(bucket.raw(k)!)]));
  const NEW = fresh();
  env.HUB_DATA_KEY = NEW;
  env.HUB_DATA_KEY_OLD = KEY;
  let rekeyed = 0;
  for (const shard of SHARDS) {
    const r = (await (await fetch(`${url}/v1/admin/rekey-chunks?shard=${shard}`, asMoga)).json()) as { rekeyed: number; more: boolean };
    rekeyed += r.rekeyed;
    assert.equal(r.more, false);
  }
  assert.equal(rekeyed, chunkKeys.length);
  for (const k of chunkKeys) assert.deepEqual(Buffer.from(bucket.raw(k)!), before.get(k), `${k} was not written again`);
  cursor = '';
  do {
    const r = (await (await fetch(`${url}/v1/admin/seal-blobs${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, asMoga)).json()) as {
      cursor: string | null;
    };
    cursor = r.cursor;
  } while (cursor);
  for (const k of chunkKeys) assert.deepEqual(Buffer.from(bucket.raw(k)!), before.get(k), `seal-blobs leaves ${k} to the ledger`);
  // the old key gone, everything opens with the new one alone
  delete env.HUB_DATA_KEY_OLD;
  const again = (await registry.run('cloud_open', { id: saved.project, name: 'after the key changed' }, createContext(dir))) as { dir: string };
  assert.equal(fs.readFileSync(path.join(again.dir, 'notes.md'), 'utf8'), 'a secret note');
  assert.ok(!Buffer.from(bucket.raw('feedback/old/a.txt')!).includes('kept before'));
});

test("the ledger keeps the first upload's key, carries it through a split, and wraps it again only over what it read", () => {
  const core = new LedgerCore(memorySql());
  const hash = `sha256-${'ab'.repeat(32)}`;
  const at = new Date().toISOString();
  const first = { dek: 'd1', kid: 'k1', nonce: 'n1' };
  assert.deepEqual(core.answer({ op: 'key', hash, key: first, at }).key, first);
  assert.deepEqual(core.answer({ op: 'key', hash, key: { dek: 'd2', kid: 'k1', nonce: 'n2' }, at }).key, first, 'a second upload seals with the first key');
  assert.deepEqual(core.answer({ op: 'stale', kid: 'k2', limit: 10 }).keys, [{ hash, ...first }]);
  core.answer({ op: 'rekey', rows: [{ hash, dek: 'x', kid: 'k2', nonce: 'n1', was: 'not what it has' }] });
  assert.equal(core.row(hash)?.dek, 'd1', 'a wrapping changed meanwhile is left alone');
  core.answer({ op: 'rekey', rows: [{ hash, dek: 'd1b', kid: 'k2', nonce: 'n1', was: 'd1' }] });
  assert.deepEqual(core.answer({ op: 'stale', kid: 'k2', limit: 10 }).keys, []);
  const child = new LedgerCore(memorySql());
  child.answer({ op: 'adopt', rows: core.some(10) });
  assert.deepEqual({ dek: child.row(hash)?.dek, kid: child.row(hash)?.kid, nonce: child.row(hash)?.nonce }, { dek: 'd1b', kid: 'k2', nonce: 'n1' });
});

test('two uploads of the same chunk seal it the same, and a chunk whose ledger row is lost still opens from its own copy', async () => {
  const kept = new Map<string, ChunkKey>();
  const chunks: ChunkKeys = {
    key: async (h, p) => (kept.has(h) ? kept.get(h)! : (kept.set(h, p), p)),
    row: async (h) => kept.get(h) ?? null,
    stale: async () => [],
    rekey: async () => {},
  };
  const bucket = r2();
  const plain = crypto.randomBytes(200);
  const k = `chunks/${'cd'.repeat(32)}`;
  await sealedR2(bucket, K, chunks).put(k, plain);
  const one = Buffer.from(bucket.raw(k)!);
  await sealedR2(bucket, K, chunks).put(k, plain);
  assert.deepEqual(Buffer.from(bucket.raw(k)!), one);
  kept.clear();
  assert.deepEqual(Buffer.from(await bytesOf(await sealedR2(bucket, K, chunks).get(k))), plain);
});

test('a room with HUB_DATA_KEY keeps its project sealed, catches a copy up from its sealed log, and reads it after a restart', async () => {
  // the room's record of a live project (hub/room-meta.ts): a room with none lets nobody in
  const data = new Map<string, unknown>([['meta', { id: 'pjseal00000000000000001', owner: 'u1', name: 'p', latest: null, updated: '', life: 'live' }]]);
  const storage = {
    get: async (k: string) => data.get(k),
    list: async (o: { prefix: string; start?: string }) =>
      new Map([...data.entries()].filter(([k]) => k.startsWith(o.prefix) && (!o.start || k >= o.start)).sort(([a], [b]) => (a < b ? -1 : 1))),
    put: async (e: Record<string, unknown>) => void Object.entries(e).forEach(([k, v]) => data.set(k, v)),
    delete: async (ks: string[]) => ks.filter((k) => data.delete(k)).length,
    deleteAll: async () => data.clear(),
  };
  const { Room } = await import('../hub/room.ts');
  type Core = {
    receive(c: string, who: unknown, m: unknown): Promise<{ msg: { t: string; applied?: { rev: number }[] } }[]>;
    view(): Promise<{ files: unknown }>;
  };
  const room = (env: unknown) =>
    (new Room({ acceptWebSocket() {}, getWebSockets: () => [], storage } as never, env as never) as unknown as { core: Core }).core;
  const core = room({ HUB_DATA_KEY: KEY });
  const who = { id: 'u1', admin: false };
  await core.receive('c1', who, { t: 'hello' });
  for (let i = 1; i <= 3; i++)
    await core.receive('c1', who, { t: 'change', seq: i, changes: [{ file: 'moga.json', path: [], value: { title: `秘密 ${i}` } }] });
  assert.ok(!JSON.stringify([...data.values()], (_, v) => (v instanceof Uint8Array ? [...v] : v)).includes('秘密'), 'no title in the storage');
  const back = await core.receive('c2', who, { t: 'hello', rev: 1 });
  assert.deepEqual(
    back[0]!.msg.applied!.map((a) => a.rev),
    [2, 3],
  );
  assert.deepEqual((await room({ HUB_DATA_KEY: KEY }).view()).files, { 'moga.json': { title: '秘密 3' } });
  await assert.rejects(room({}).view(), /another HUB_DATA_KEY/, 'a room without the key refuses what was sealed');
});

test('the key changes without anyone losing a thing: the old one still opens, sealOld and a room move everything to the new', async () => {
  assert.throws(() => dataKeys({ HUB_DATA_KEY_OLD: KEY }), /without HUB_DATA_KEY/);
  const NEW = fresh();
  const rotated = dataKeys({ HUB_DATA_KEY: NEW, HUB_DATA_KEY_OLD: ` ${KEY} ` })!;
  assert.deepEqual(rotated, { now: NEW, old: [KEY] });

  const bucket = r2();
  const plain = crypto.randomBytes(300);
  await sealedR2(bucket, K).put('chunks/a', plain, { httpMetadata: { contentType: 'video/mp4' } });
  await sealedR2(bucket, rotated).put('chunks/b', plain);
  const both = sealedR2(bucket, rotated);
  assert.deepEqual(Buffer.from(await bytesOf(await both.get('chunks/a', { range: { offset: 20, length: 50 } }))), plain.subarray(20, 70));
  const before = Buffer.from(bucket.raw('chunks/a')!);
  const wrappedBefore = (await bucket.get('chunks/a'))!.customMetadata!.dek;
  assert.equal(await both.sealOld!(['chunks/a', 'chunks/b']), 1, 'only what the old key sealed is sealed again');
  assert.deepEqual(Buffer.from(bucket.raw('chunks/a')!), before, 'changing the key wraps the data key again; the bytes stay');
  assert.notEqual((await bucket.get('chunks/a'))!.customMetadata!.dek, wrappedBefore);
  const onlyNew = sealedR2(bucket, { now: NEW, old: [] });
  assert.deepEqual(Buffer.from(await bytesOf(await onlyNew.get('chunks/a'))), plain);
  assert.equal((await bucket.get('chunks/a'))!.customMetadata!.kid, await keyId(NEW));

  const data = new Map<string, unknown>();
  const raw = {
    get: async (k: string) => data.get(k),
    list: async (o: { prefix: string }) => new Map([...data.entries()].filter(([k]) => k.startsWith(o.prefix))),
    put: async (e: Record<string, unknown>) => void Object.entries(e).forEach(([k, v]) => data.set(k, v)),
    delete: async (ks: string[]) => ks.filter((k) => data.delete(k)).length,
    deleteAll: async () => data.clear(),
  } as never as Parameters<typeof sealedStorage>[0];
  await sealedStorage(raw, K).put({ 'f:moga.json': { title: 'x' } });
  assert.deepEqual(Object.fromEntries(await sealedStorage(raw, rotated).list({ prefix: 'f:' })), { 'f:moga.json': { title: 'x' } });
  assert.equal((data.get('f:moga.json') as { kid: string }).kid, await keyId(NEW), 'a room seals with the new key as it reads');
  assert.deepEqual(await sealedStorage(raw, { now: NEW, old: [] }).get('f:moga.json'), { title: 'x' });
});

test('a deploy that lost the key or got another one fails loudly instead of sealing with a key nobody kept', async () => {
  const id = await keyId(KEY);
  assert.throws(() => dataKeys({ HUB_DATA_KEY_ID: id }), /HUB_DATA_KEY is missing/);
  const wrong = sealedR2(r2(), dataKeys({ HUB_DATA_KEY: fresh(), HUB_DATA_KEY_ID: id }));
  await assert.rejects(wrong.put('chunks/x', new Uint8Array(4)), /put the kept key back/);
  const right = sealedR2(r2(), dataKeys({ HUB_DATA_KEY: KEY, HUB_DATA_KEY_ID: id }));
  await right.put('chunks/x', new Uint8Array(4));
  assert.equal((await bytesOf(await right.get('chunks/x'))).length, 4);
});

test('a wrapped data key opens only for its own object', async () => {
  const bucket = r2();
  const blobs = sealedR2(bucket, K);
  await blobs.put('covers/a.webp', new Uint8Array([1, 2, 3]));
  await blobs.put('covers/b.webp', new Uint8Array([4, 5, 6]));
  const a = (await bucket.get('covers/a.webp'))!.customMetadata!;
  await bucket.put('covers/b.webp', bucket.raw('covers/b.webp')!, { customMetadata: { ...(await bucket.get('covers/b.webp'))!.customMetadata!, dek: a.dek! } });
  await assert.rejects(blobs.get('covers/b.webp').then((o) => o!.arrayBuffer()));
});

test("a sealed object's body is read once, as R2's is: as a stream or as bytes, whichever the caller asks for", async () => {
  const bucket = r2();
  const plain = crypto.randomBytes(3000);
  await sealedR2(bucket, K).put('covers/once.webp', plain);
  // R2 on Cloudflare: touching body uses it up, and arrayBuffer after that throws (and the other way round)
  const once = {
    ...bucket,
    get: async (k: string, o?: { range?: { offset: number; length?: number } }) => {
      const got = await bucket.get(k, o);
      if (!got) return null;
      const all = new Uint8Array(await got.arrayBuffer());
      let used = false;
      const use = () => {
        if (used) throw new TypeError('Body has already been used');
        used = true;
      };
      return {
        size: got.size,
        customMetadata: got.customMetadata,
        get body() {
          use();
          return new Response(all).body!;
        },
        arrayBuffer: async () => (use(), all.buffer),
      };
    },
  };
  const blobs = sealedR2(once, K);
  assert.deepEqual(Buffer.from(await bytesOf(await blobs.get('covers/once.webp'))), plain);
  assert.deepEqual(Buffer.from(await new Response((await blobs.get('covers/once.webp'))!.body).arrayBuffer()), plain);
});
