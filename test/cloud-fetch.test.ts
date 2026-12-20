// A file of several chunks comes a chunk at a time into a file beside its place, checked chunk by chunk and whole, and
// is moved in whole (ops/cloud-fetch.ts, sync.md#large): before, a cloud open, a pull, a public link and a live copy
// held each file whole in memory while it came, about twice its size at the end, so a video of a few GB took gigabytes.
// Against a Hub answered in this process (global fetch mocked): the chunks are the Hub's real size, 32 MiB.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { CHUNK, cloudOpen } from '../ops/cloud.ts';
import { fetchFile, fetchPlaced, hubChunks } from '../ops/cloud-fetch.ts';
import type { ManifestFile } from '../ops/cloud-files.ts';
import { hubMedia } from '../ops/live-sync.ts';
import { newAccountKey, SEAL_OVERHEAD, sealChunk, sealWith } from '../ops/seal.ts';

const HUB = 'http://hub.test';
process.env.MOGA_HUB_URL = HUB;
const sum = (b: Uint8Array) => 'sha256-' + crypto.createHash('sha256').update(b).digest('hex');

/** A file of three chunks, each its own bytes, the last short. */
const big = Buffer.concat([Buffer.alloc(CHUNK, 1), Buffer.alloc(CHUNK, 2), Buffer.alloc(4096, 3)]);
const pieces = (b: Uint8Array) => Array.from({ length: Math.ceil(b.length / CHUNK) }, (_, i) => b.subarray(i * CHUNK, (i + 1) * CHUNK));

/** The Hub's chunks by name, and what a snapshot names: plain, or sealed as seal.ts seals them. */
function describe(bytes: Uint8Array, chunks: Map<string, Uint8Array>, seal?: ReturnType<typeof sealWith>): ManifestFile {
  const sha256 = sum(bytes);
  const names = pieces(bytes).map((p, i) => {
    const body = seal ? sealChunk(seal, sha256, i, p) : p;
    chunks.set(sum(body), body);
    return sum(body);
  });
  return { size: bytes.length, sha256, chunks: names };
}

/** Answers the Hub's project, snapshot and chunk requests; counts the chunks asked for. */
function hub(t: TestContext, chunks: Map<string, Uint8Array>, files: Record<string, ManifestFile> = {}) {
  const asked: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { 'content-type': 'application/json' } });
    if (u.pathname === '/v1/projects/p1') return json({ id: 'p1', name: 'Big', latest: 's1' });
    if (u.pathname === '/v1/projects/p1/snapshots/s1') return json({ format: 1, name: 'Big', files });
    const c = /^\/v1\/chunks\/(.+)$/.exec(u.pathname)?.[1];
    const body = c && chunks.get(c);
    if (!body) return new Response('not found', { status: 404 });
    asked.push(c);
    return new Response(body as unknown as BodyInit, { headers: { 'content-length': String(body.length) } });
  });
  return asked;
}

/** The largest buffer made while fn runs. */
async function largest(t: TestContext, fn: () => Promise<unknown>): Promise<number> {
  let max = 0;
  const mocks = (['alloc', 'allocUnsafe', 'allocUnsafeSlow', 'concat'] as const).map((name) => {
    const real = Buffer[name] as (...a: unknown[]) => Buffer;
    return t.mock.method(Buffer, name, (...a: unknown[]) => {
      const b = real.apply(Buffer, a);
      max = Math.max(max, b.length);
      return b;
    });
  });
  try {
    await fn();
  } finally {
    for (const m of mocks) m.mock.restore();
  }
  return max;
}

const tempsIn = (dir: string) =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir, { recursive: true })
        .map(String)
        .filter((f) => f.endsWith('.tmp'))
    : [];
const holds = (file: string, bytes: Uint8Array) => fs.statSync(file).size === bytes.length && sum(fs.readFileSync(file)) === sum(bytes);

test('a cloud open fetches a file of several chunks a chunk at a time, never whole, and moves it into place', async (t) => {
  const chunks = new Map<string, Uint8Array>();
  const config = Buffer.from(JSON.stringify({ name: 'Big' }));
  const files = { 'moga.json': describe(config, chunks), 'media/big.mp4': describe(big, chunks), 'history/objects/big.mp4': describe(big, chunks) };
  const asked = hub(t, chunks, files);
  let dir = '';
  const max = await largest(t, async () => (dir = (await cloudOpen('p1')).dir));
  assert.ok(max <= CHUNK + SEAL_OVERHEAD, `a buffer of ${max} bytes was made: the file was held whole`);
  assert.ok(holds(path.join(dir, 'media/big.mp4'), big) && holds(path.join(dir, 'history/objects/big.mp4'), big));
  assert.equal(asked.length, 1 + 3, 'the same bytes under two names come once');
  assert.deepEqual(tempsIn(dir), []);
});

test('a live copy fetches into a file beside its place, a chunk at a time; a failed or halted fetch leaves nothing', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-fetch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const chunks = new Map<string, Uint8Array>();
  const f = describe(big, chunks);
  hub(t, chunks);
  const media = hubMedia('p1', async () => {}, false, undefined, dir);
  const into = path.join(dir, 'media', 'big.mp4.moga-1-a.tmp');
  let seen = 0;
  const max = await largest(t, () => media.fetch('media/big.mp4', f, into, (done) => (seen = done)));
  assert.ok(max <= CHUNK + SEAL_OVERHEAD, `a buffer of ${max} bytes was made: the file was held whole`);
  assert.ok(holds(into, big));
  assert.equal(seen, big.length);
  fs.rmSync(into);

  // the chunks are each as named, the whole is not what the room names: nothing is left
  await assert.rejects(media.fetch('media/big.mp4', { ...f, sha256: sum(Buffer.from('other')) }, into), /did not arrive whole/);
  assert.deepEqual(tempsIn(dir), []);
  // halted while it waited its turn: not started
  await assert.rejects(
    media.fetch('media/big.mp4', f, into, undefined, () => true),
    /stopped/,
  );
  assert.deepEqual(tempsIn(dir), []);

  // the file in place already holds these bytes: read a piece at a time, nothing written
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media/big.mp4'), big);
  let answer: unknown;
  const here = await largest(t, async () => (answer = await media.fetch('media/big.mp4', f, into)));
  assert.equal(answer, 'here');
  assert.ok(here <= CHUNK, `a buffer of ${here} bytes was made: the file in place was read whole`);
  assert.ok(!fs.existsSync(into));
});

test('a sealed file is opened a chunk at a time and checked whole; without its key nothing is left', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-sealed-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const seal = sealWith(newAccountKey(), { key: 'k', salt: 'aabbccddeeff00112233445566778899' });
  const chunks = new Map<string, Uint8Array>();
  const plain = big.subarray(0, CHUNK + 10);
  const f = describe(plain, chunks, seal);
  hub(t, chunks);
  const into = path.join(dir, 'clip.mp4.moga-1-b.tmp');
  const max = await largest(t, () => fetchFile('p1', 'media/clip.mp4', f, into, { seal }));
  assert.ok(max <= CHUNK + SEAL_OVERHEAD, `a buffer of ${max} bytes was made`);
  assert.ok(holds(into, plain));
  fs.rmSync(into);
  await assert.rejects(fetchFile('p1', 'media/clip.mp4', f, into, {}), /no key for it/);
  const other = sealWith(newAccountKey(), { key: 'k', salt: 'aabbccddeeff00112233445566778899' });
  await assert.rejects(fetchFile('p1', 'media/clip.mp4', f, into, { seal: other }), /a key this device does not have/);
  assert.deepEqual(tempsIn(dir), []);
});

test('cancelling as the final chunk completes preserves the previous file', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-cancel-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'clip.mp4');
  fs.writeFileSync(file, 'previous');
  const chunks = new Map<string, Uint8Array>();
  const f = describe(Buffer.from('replacement'), chunks);
  hub(t, chunks);
  const stop = new AbortController();
  await assert.rejects(
    fetchPlaced([file], 'clip.mp4', f, hubChunks('p1'), {
      signal: stop.signal,
      onProgress(d) {
        if (d.status === 'done') stop.abort(new Error('closed'));
      },
    }),
    /closed/,
  );
  assert.equal(fs.readFileSync(file, 'utf8'), 'previous');
  assert.deepEqual(fs.readdirSync(dir), ['clip.mp4']);
});

test('an empty replacement respects cancellation before opening and before the rename', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-empty-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'clip.mp4');
  fs.writeFileSync(file, 'previous');
  const f = describe(Buffer.alloc(0), new Map());
  for (const before of [true, false]) {
    const stop = new AbortController();
    if (before) stop.abort(new Error('closed'));
    const placing = fetchPlaced([file], 'clip.mp4', f, hubChunks('p1'), { signal: stop.signal });
    if (!before) stop.abort(new Error('closed'));
    await assert.rejects(placing, /closed/);
    assert.equal(fs.readFileSync(file, 'utf8'), 'previous');
    assert.deepEqual(fs.readdirSync(dir), ['clip.mp4']);
  }
});
