// A room keeping what it holds as its project's first save (hub/room-keep.ts, docs/decisions/sync.md#create): its
// documents go up as chunks, its media are named by chunks already on the Hub, and one whose chunks are not there stays
// out; a room with no document keeps nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { d1, ledgers, r2 } from '../hub/local.ts';
import { keepRoom } from '../hub/room-keep.ts';
import { chunkSizes } from '../hub/ledger.ts';
import type { Env } from '../hub/worker.ts';

const meta = { id: 'pjkeep000000000000000001', owner: 'user_ana', name: 'Teaser', latest: null, updated: 't', life: 'live' as const };

test("a room's documents and media on the Hub become a save; media not on the Hub and an empty room keep nothing", async () => {
  const env = { DB: d1(), BLOBS: r2() } as unknown as Env;
  env.LEDGERS = ledgers(env);
  const media = 'sha256-' + 'a'.repeat(64);
  await env.DB.prepare(`INSERT INTO legacy_chunks (hash, size, created_at) VALUES (?, ?, ?)`).bind(media, 1000, 't').run();
  assert.equal(await keepRoom(env, meta, { 'media/a.mp4': { $bytes: { size: 1000, sha256: media, chunks: [media] } } }), null, 'no document: nothing kept');

  const kept = (await keepRoom(env, meta, {
    'moga.json': { name: 'Teaser' },
    'media/a.mp4': { $bytes: { size: 1000, sha256: media, chunks: [media] } },
    'media/b.mp4': { $bytes: { size: 5, sha256: 'sha256-' + 'b'.repeat(64), chunks: ['sha256-' + 'b'.repeat(64)] } },
  }))!;
  const manifest = JSON.parse(new TextDecoder().decode(await (await env.BLOBS.get(`snapshots/${kept.snap.id}.json`))!.arrayBuffer()));
  assert.deepEqual(Object.keys(manifest.files).sort(), ['media/a.mp4', 'moga.json'], 'a media file whose chunks are not on the Hub stays out');
  const doc = manifest.files['moga.json'];
  const bytes = new Uint8Array(await (await env.BLOBS.get(`chunks/${doc.sha256.slice(7)}`))!.arrayBuffer());
  assert.equal(doc.sha256, `sha256-${createHash('sha256').update(bytes).digest('hex')}`);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(bytes)), { name: 'Teaser' });
  assert.equal((await chunkSizes(env, [doc.sha256])).get(doc.sha256), bytes.length, 'its chunk is on the Hub');
  assert.deepEqual([kept.snap.files, kept.snap.size, kept.snap.public], [2, 1000 + bytes.length, false]);
  assert.deepEqual(kept.items.map((i) => i.hash).sort(), [doc.sha256, media].sort());
});
