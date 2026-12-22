// #1625. Only the transport is replaced. Both projects use the same Worker, space and chunk ledger.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chunkRow, shardOf, sweepChunks } from '../hub/ledger.ts';
import { d1, r2, rooms, spaces } from '../hub/local.ts';
import { ownQuota, seedPerson, seedSession } from '../hub/people.ts';
import { exportScopes, keepRoomBytes, spaceUsed } from '../hub/space.ts';
import worker, { type Env } from '../hub/worker.ts';
import { deleteCloudProject, hashFile, reserveFile, uploadFile, type ManifestFile } from '../ops/cloud.ts';
import { fetchFile } from '../ops/cloud-fetch.ts';
import { schedules } from './collaboration-seeds.ts';

const owner = 'user_ana';
const session = 'mh_user_ana.' + '0'.repeat(64);
const url = 'http://localhost';
const hour = 3_600_000;
/** A file of a cloud project fetched to disk, then read. */
async function fetched(id: string, rel: string, f: ManifestFile) {
  const into = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-fetched-')), 'file');
  await fetchFile(id, rel, f, into);
  return fs.readFileSync(into);
}

schedules('two projects contend for the last upload, cancel, retry and share its bytes', async (seed, random, t) => {
  const bucket = r2();
  const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'local' };
  const space = spaces(env);
  env.SPACES = space;
  env.ROOMS = rooms(undefined, env);
  const pending: Promise<unknown>[] = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-uploads-'));
  const old = { MOGA_HUB_URL: process.env.MOGA_HUB_URL, MOGA_HUB_TOKEN: process.env.MOGA_HUB_TOKEN };
  process.env.MOGA_HUB_URL = url;
  process.env.MOGA_HUB_TOKEN = session;
  t.after(async () => {
    for (const k of ['MOGA_HUB_URL', 'MOGA_HUB_TOKEN'] as const) {
      if (old[k] === undefined) delete process.env[k];
      else process.env[k] = old[k];
    }
    fs.rmSync(dir, { force: true, recursive: true });
    await Promise.all(pending);
  });
  // Cancel once, either before the PUT lands or between its commit and the acknowledgement.
  const controller = new AbortController();
  const landed = seed % 2 === 0;
  let interrupt = true;
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    assert.equal(new URL(req.url).origin, url);
    const dispatch = () => worker.fetch(req, env, { waitUntil: (p) => void pending.push(p) });
    if (req.method !== 'PUT' || !interrupt) return dispatch();
    interrupt = false;
    if (landed) assert.equal((await dispatch()).status, 201);
    controller.abort();
    throw new Error('cancelled');
  });
  const size = 256 + Math.floor(random() * 512);
  await seedPerson(env, owner, 'Ana');
  await seedSession(env, owner, session);
  await ownQuota(env, owner, size);
  const make = async (n: number) => {
    const res = await fetch(url + '/v1/projects', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + session, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Upload ' + n }),
    });
    assert.equal(res.status, 201);
    const { id } = (await res.json()) as { id: string };
    const rel = 'media/' + n + '.mp4';
    const abs = path.join(dir, n + '.mp4');
    const bytes = Buffer.alloc(size, (seed + n) % 256);
    fs.writeFileSync(abs, bytes);
    return { id, rel, abs, bytes, file: hashFile(abs, rel, {}) };
  };
  const projects = [await make(1), await make(2)];
  const shards = [...new Set(projects.map(({ file }) => shardOf(file.sha256)))];
  const sweep = () => sweepChunks(env, async () => new Set<string>(), Date.now() + 2 * hour, shards);
  if (random() < 0.5) projects.reverse();
  const race = await Promise.allSettled(projects.map(({ id, file }) => reserveFile(id, file)));
  const winner = race.findIndex((r) => r.status === 'fulfilled');
  assert.notEqual(winner, -1);
  const a = projects[winner]!;
  const b = projects[1 - winner]!;
  const refusal = race[1 - winner]!;
  assert.equal(refusal.status, 'rejected');
  assert.deepEqual(refusal.reason.full, { used: size, quota: size, need: size });
  assert.equal(await spaceUsed(env, owner), size);
  assert.ok(!(await chunkRow(env, b.file.sha256))?.spaces);
  await assert.rejects(uploadFile(a.abs, a.rel, a.file, { signal: controller.signal }), /cancelled/);
  assert(controller.signal.aborted);
  assert.equal((await chunkRow(env, a.file.sha256))?.size, landed ? size : 0);
  await sweep();
  assert.equal((await chunkRow(env, a.file.sha256))?.spaces, 1, 'the cancelled upload still has a reservation');
  await assert.rejects(reserveFile(b.id, b.file), /full/);
  // Run the space alarm after an inactive day. The cancelled upload no longer blocks the other project.
  await space.all.get(owner)!.answer({ op: 'expire', before: new Date(0).toISOString(), reserved: new Date(Date.now() + hour).toISOString() });
  assert.equal(await spaceUsed(env, owner), 0);
  await sweep();
  assert.equal(await chunkRow(env, a.file.sha256), null);
  // A now uses B's exact content. Either project can upload first and the other needs no further PUT.
  const { file, bytes } = b;
  await Promise.all(projects.map(({ id }) => reserveFile(id, file)));
  assert.equal(await spaceUsed(env, owner), size);
  assert.equal((await chunkRow(env, file.sha256))?.spaces, 1);
  fs.writeFileSync(a.abs, bytes);
  const [first, second] = random() < 0.5 ? [a, b] : [b, a];
  const firstUpload = uploadFile(first.abs, first.rel, file);
  const uploads = [firstUpload];
  if (random() < 0.5) uploads.push(uploadFile(second.abs, second.rel, file));
  const sent = await Promise.all(uploads);
  assert.ok(sent.some((r) => r.sent === 1 && r.bytes === size));
  assert.equal(bucket.keys().filter((k) => k.startsWith('chunks/')).length, 1);
  assert.deepEqual(await uploadFile(second.abs, second.rel, file), { sent: 0, bytes: 0 });
  const link = (id: string) => keepRoomBytes(env, id, owner, file.chunks, []);
  await link(first.id);
  const other = 'u:' + second.id + ':' + file.sha256;
  assert.ok((await exportScopes(env, owner, [other]))[other], 'the first link must not settle the other reservation');
  assert.deepEqual(await fetched(first.id, first.rel, file), bytes);
  if (random() < 0.5) await Promise.all([deleteCloudProject(first.id), link(second.id)]);
  else {
    await deleteCloudProject(first.id);
    await sweep();
    await link(second.id);
  }
  assert.deepEqual(await exportScopes(env, owner, [other]), {});
  assert.equal(await spaceUsed(env, owner), size);
  await sweep();
  assert.deepEqual(await fetched(second.id, second.rel, file), bytes);
  await deleteCloudProject(second.id);
  assert.equal(await spaceUsed(env, owner), 0);
  await sweep();
  assert.equal(await chunkRow(env, file.sha256), null);
  assert.deepEqual(
    bucket.keys().filter((k) => k.startsWith('chunks/')),
    [],
  );
});
