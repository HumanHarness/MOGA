// Changing the Hub's own key (hub/keyring.ts, scripts/hub-rotate-key.ts): every key is archived to MOGA's offline key
// before it is used and carried in the next key's keyring, so after any number of changes everything still opens with
// only the newest key set, and nothing in R2 is written again for a chunk.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../hub/local.ts';
import { seedPerson, seedSession } from '../hub/people.ts';
import { type Env } from '../hub/worker.ts';
import { dataKeys, keyId, sealedStorage } from '../hub/at-rest.ts';
import { archive, archiveAt, archivePair, unarchive, type Archived } from '../hub/keyring.ts';
import { SHARDS } from '../hub/ledger.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const fresh = () => crypto.randomBytes(32).toString('base64');

test('an archived key opens only with the archive private half, and says which key it is', async () => {
  const pair = await archivePair();
  const key = fresh();
  const a = await archive(key, pair.publicKey);
  assert.equal(a.id, await keyId(key));
  assert.ok(!JSON.stringify(a).includes(key));
  assert.equal(await unarchive(a, pair.privateKey), key);
  await assert.rejects(unarchive(a, (await archivePair()).privateKey));
  await assert.rejects(unarchive({ ...a, id: 'not its id' }, pair.privateKey));
});

test('the key changes three times on a running Hub: each archived first, everything opens with the newest alone', async () => {
  process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  const pair = await archivePair();
  const bucket = r2();
  const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'secret', HUB_KEY_ARCHIVE_PUBLIC: pair.publicKey };
  const { server, url } = await serve(env);
  after(() => server.close());
  process.env.MOGA_HUB_URL = url;
  const ana = `mh_user_ana.${'0'.repeat(64)}`;
  await seedPerson(env, 'user_ana', 'Ana', null);
  await seedSession(env, 'user_ana', ana, false);
  process.env.MOGA_HUB_TOKEN = ana;
  const asMoga = (method = 'GET', body?: unknown) => ({
    method,
    headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const keyring = (next: string) => fetch(`${url}/v1/admin/keyring`, asMoga('POST', { next }));
  const ids = async () => (await (await fetch(`${url}/v1/admin/key-id`, asMoga())).json()) as { now: string | null; opens: string[] };
  // what the script does after setting the key
  const sealAll = async () => {
    for (const shard of SHARDS) await fetch(`${url}/v1/admin/rekey-chunks?shard=${shard}`, asMoga('POST'));
    let cursor: string | null = '';
    do {
      const r = (await (await fetch(`${url}/v1/admin/seal-blobs${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, asMoga('POST'))).json()) as {
        cursor: string | null;
      };
      cursor = r.cursor;
    } while (cursor);
  };
  const setKey = async (k: string) => {
    env.HUB_DATA_KEY = k;
    env.HUB_DATA_KEY_ID = await keyId(k);
  };

  assert.equal((await fetch(`${url}/v1/admin/keyring`, { method: 'POST', headers: { authorization: `Bearer ${ana}` }, body: '{}' })).status, 403);
  assert.deepEqual(await ids(), { now: null, opens: [] });

  // a project saved before the Hub had a key
  const dir = tmpProject();
  fs.writeFileSync(path.join(dir, 'notes.md'), 'a secret note');
  const saved = (await registry.run('cloud_save', {}, createContext(dir))) as { project: string };

  const keys = [fresh(), fresh(), fresh()];
  for (const [i, k] of keys.entries()) {
    const r = await keyring(k);
    assert.equal(r.status, 200, await r.clone().text());
    assert.equal(((await r.json()) as { next: string }).next, await keyId(k));
    // archived and carried before it is set
    assert.ok(bucket.raw(archiveAt(await keyId(k))));
    await setKey(k);
    const now = await ids();
    assert.equal(now.now, await keyId(k));
    assert.deepEqual(now.opens.sort(), (await Promise.all(keys.slice(0, i + 1).map(keyId))).sort(), 'opens with every key it ever had');
    const chunks = bucket.keys().filter((x) => x.startsWith('chunks/'));
    const before = new Map(chunks.map((x) => [x, Buffer.from(bucket.raw(x)!)]));
    await sealAll();
    if (i > 0) for (const x of chunks) assert.deepEqual(Buffer.from(bucket.raw(x)!), before.get(x), `${x} is not written again`);
    fs.writeFileSync(path.join(dir, 'notes.md'), `a secret note ${i}`);
    await registry.run('cloud_save', {}, createContext(dir));
    const opened = (await registry.run('cloud_open', { id: saved.project, name: `after key ${i}` }, createContext(dir))) as { dir: string };
    assert.equal(fs.readFileSync(path.join(opened.dir, 'notes.md'), 'utf8'), `a secret note ${i}`);
  }
  // after a leak (--leaked): the chunks' own copies of their sealing are wrapped with the newest key too, bytes unchanged
  const chunks = bucket.keys().filter((x) => x.startsWith('chunks/'));
  const bytes = new Map(chunks.map((x) => [x, Buffer.from(bucket.raw(x)!)]));
  const newest = await keyId(keys[2]!);
  assert.ok((await Promise.all(chunks.map(async (x) => (await bucket.get(x))!.customMetadata!.kid))).some((k) => k !== newest));
  let c: string | null = '';
  do {
    const r = (await (await fetch(`${url}/v1/admin/seal-blobs?copies=1${c ? `&cursor=${encodeURIComponent(c)}` : ''}`, asMoga('POST'))).json()) as {
      cursor: string | null;
    };
    c = r.cursor;
  } while (c);
  for (const x of chunks) {
    assert.equal((await bucket.get(x))!.customMetadata!.kid, newest, `${x}'s own copy is wrapped with the newest key`);
    assert.deepEqual(Buffer.from(bucket.raw(x)!), bytes.get(x));
  }
  const last = (await registry.run('cloud_open', { id: saved.project, name: 'after the leak' }, createContext(dir))) as { dir: string };
  assert.equal(fs.readFileSync(path.join(last.dir, 'notes.md'), 'utf8'), 'a secret note 2');
  // a key used before is refused; each archive entry opens to its key
  assert.equal((await keyring(keys[0]!)).status, 409);
  for (const k of keys) {
    const entry = JSON.parse(new TextDecoder().decode(bucket.raw(archiveAt(await keyId(k)))!)) as Archived;
    assert.equal(await unarchive(entry, pair.privateKey), k);
  }
  // nothing in the bucket holds a key in the clear
  for (const x of bucket.keys()) for (const k of keys) assert.ok(!Buffer.from(bucket.raw(x)!).includes(k), `${x} holds no key`);
});

test("a room's values sealed with an older key open through the keyring, and are sealed with the newest as read", async () => {
  const bucket = r2();
  const pair = await archivePair();
  const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'secret', HUB_KEY_ARCHIVE_PUBLIC: pair.publicKey };
  const { server, url } = await serve(env);
  after(() => server.close());
  const data = new Map<string, unknown>();
  const raw = {
    get: async (k: string) => data.get(k),
    list: async (o: { prefix: string }) => new Map([...data.entries()].filter(([k]) => k.startsWith(o.prefix))),
    put: async (e: Record<string, unknown>) => void Object.entries(e).forEach(([k, v]) => data.set(k, v)),
    delete: async (ks: string[]) => ks.filter((k) => data.delete(k)).length,
    deleteAll: async () => data.clear(),
  } as never as Parameters<typeof sealedStorage>[0];
  const one = fresh();
  const two = fresh();
  await fetch(`${url}/v1/admin/keyring`, { method: 'POST', headers: { authorization: 'Bearer secret' }, body: JSON.stringify({ next: one }) });
  await sealedStorage(raw, dataKeys({ HUB_DATA_KEY: one, BLOBS: bucket })).put({ 'f:moga.json': { title: 'x' } });
  env.HUB_DATA_KEY = one;
  await fetch(`${url}/v1/admin/keyring`, { method: 'POST', headers: { authorization: 'Bearer secret' }, body: JSON.stringify({ next: two }) });
  const later = sealedStorage(raw, dataKeys({ HUB_DATA_KEY: two, BLOBS: bucket }));
  assert.deepEqual(Object.fromEntries(await later.list({ prefix: 'f:' })), { 'f:moga.json': { title: 'x' } });
  assert.equal((data.get('f:moga.json') as { kid: string }).kid, await keyId(two));
});
