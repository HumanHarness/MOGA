// The chunk ledger (hub/ledger.ts, docs/decisions/hub.md#chunk-ledger): how many spaces hold each chunk, in shards named
// by the hash's first hex digits. A count-up that needs the bytes is refused in every shard when one lacks them; an
// upload or a publish never races the sweep into deleting bytes in use; a shard split cut off half way keeps every count;
// D1's rows from before are taken once. The design is checked in formal/ledger (pnpm verify:ledger).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1, ledgers, r2 } from '../hub/local.ts';
import { chunkRow, chunkSizes, claimChunk, countChunks, landChunk, ledgerAsk, splitShard, touchChunks } from '../hub/ledger.ts';
import { sweep } from '../hub/projects.ts';
import type { Env } from '../hub/worker.ts';

const HOUR = 3_600_000;
/** A chunk hash starting with these hex digits. */
const H = (prefix: string, n = 0) => `sha256-${(prefix + n.toString(16).padStart(4, '0')).padEnd(64, '0')}`;

function hub() {
  const env = { DB: d1(), BLOBS: r2() } as unknown as Env & { BLOBS: ReturnType<typeof r2> };
  env.LEDGERS = ledgers(env);
  return env;
}
/** Uploads a chunk as PUT /v1/chunks does: claimed, its bytes written, then its size kept. */
async function upload(env: ReturnType<typeof hub>, hash: string, size = 10) {
  assert.ok(await claimChunk(env, hash));
  await env.BLOBS.put(`chunks/${hash.slice(7)}`, new Uint8Array(size));
  assert.ok(await landChunk(env, hash, size));
}

test('a count-up that needs bytes the Hub lacks is refused in every shard, and what one shard took is counted back', async () => {
  const env = hub();
  const [a, b, c] = [H('0a'), H('0b'), H('0c')];
  await upload(env, a);
  await upload(env, b);
  assert.deepEqual(await countChunks(env, [a, b, c], 1, [a, b, c]), [c]);
  assert.deepEqual([(await chunkRow(env, a))?.spaces, (await chunkRow(env, b))?.spaces], [0, 0], 'taken nowhere');
  assert.equal(await chunkRow(env, c), null);
  // a reservation counts a chunk before its bytes come: held at size 0, and chunks/missing still lists it
  assert.deepEqual(await countChunks(env, [a, c], 1, [a]), []);
  assert.deepEqual({ ...(await chunkRow(env, c)), created: '' }, { hash: c, size: 0, created: '', spaces: 1, released: null, doomed: null });
  assert.deepEqual([...(await chunkSizes(env, [a, c])).keys()], [a]);
  await countChunks(env, [a, c], -1);
  assert.ok((await chunkRow(env, a))?.released, 'marked when none holds it');
});

test('the sweep takes a chunk nobody holds after the hour, spares one a package lists, and an upload or publish meanwhile is refused', async () => {
  const env = hub();
  const [lone, held, listed] = [H('1a'), H('1b'), H('1c')];
  for (const h of [lone, held, listed]) await upload(env, h);
  await countChunks(env, [held], 1, [held]);
  await env.DB.prepare(`INSERT INTO package_chunks (package, hash, size) VALUES ('pkg', ?, 10)`).bind(listed).run();
  await sweep(env);
  assert.ok(await chunkRow(env, lone), 'within the hour: kept');
  await sweep(env, Date.now() + 2 * HOUR);
  assert.equal(await chunkRow(env, lone), null);
  assert.ok(!env.BLOBS.keys().includes(`chunks/${lone.slice(7)}`), 'its bytes gone');
  assert.ok(await chunkRow(env, held), 'a space holds it');
  assert.equal((await chunkRow(env, listed))?.doomed, null, 'a package lists it: spared');
  assert.ok(env.BLOBS.keys().includes(`chunks/${listed.slice(7)}`));

  // chosen by the sweep: a claim, a put, a count-up and a publish's touch are all refused until it is dropped
  const late = H('1d');
  await upload(env, late);
  const doomed = await ledgerAsk(env, '1d', { op: 'doom', before: new Date(Date.now() + HOUR).toISOString(), at: new Date().toISOString(), limit: 10 });
  assert.deepEqual(doomed.hashes, [late]);
  assert.equal(await claimChunk(env, late), false);
  assert.equal(await landChunk(env, late, 10), false);
  assert.deepEqual(await countChunks(env, [late], 1), [late]);
  assert.deepEqual(await touchChunks(env, [late]), [late]);
  assert.equal((await chunkSizes(env, [late])).size, 0, 'a save reads it as missing');
  await ledgerAsk(env, '1d', { op: 'drop', hashes: [late] });
  await upload(env, late);
  assert.deepEqual(await touchChunks(env, [late]), [], 'sent again, it lands');
});

test('a shard splits into 16 while it keeps answering; cut off half way, no count is lost or doubled', async () => {
  const env = hub();
  const hashes = Array.from({ length: 300 }, (_, i) => H('20' + (i % 16).toString(16), i));
  for (const h of hashes) await upload(env, h);
  await countChunks(env, hashes, 1, hashes);
  await countChunks(env, hashes.slice(0, 50), 1, hashes);
  // the split is cut off after its first batch reached the children
  const inner = env.LEDGERS!;
  let adopts = 0;
  env.LEDGERS = {
    ...inner,
    get: (id: unknown) => ({
      fetch: async (req: Request) => {
        const a = (await req.clone().json()) as { op: string };
        if (a.op === 'adopt' && ++adopts > 3) throw new Error('cut off');
        return inner.get(id).fetch(req);
      },
    }),
  } as never;
  await assert.rejects(splitShard(env, '20'));
  env.LEDGERS = inner;
  const spaces = async () => Promise.all(hashes.map(async (h) => (await chunkRow(env, h))?.spaces));
  const want = hashes.map((_, i) => (i < 50 ? 2 : 1));
  assert.deepEqual(await spaces(), want, 'half split: every row answered once, as it was');
  await countChunks(env, hashes.slice(0, 50), -1);
  await splitShard(env, '20');
  assert.deepEqual(
    await spaces(),
    hashes.map(() => 1),
    'finished: the children hold the counts',
  );
  assert.equal((await ledgerAsk(env, '20', { op: 'row', hash: H('20', 0) })).row?.spaces, 1, 'the parent forwards');
});

test("a row dropped while its shard splits is dropped from the child's copy too (formal/ledger DropCopy)", async () => {
  const env = hub();
  const h = H('300', 1);
  await upload(env, h);
  // copied to the child, cut off before the parent let it go
  const row = (await chunkRow(env, h))!;
  await ledgerAsk(env, '300', { op: 'adopt', rows: [row] });
  const inner = env.LEDGERS!;
  env.LEDGERS = {
    ...inner,
    get: (id: unknown) => ({
      fetch: async (req: Request) => {
        if (((await req.clone().json()) as { op: string }).op === 'adopt') throw new Error('cut off');
        return inner.get(id).fetch(req);
      },
    }),
  } as never;
  await assert.rejects(splitShard(env, '30'));
  env.LEDGERS = inner;
  const doomed = await ledgerAsk(env, '30', { op: 'doom', before: new Date(Date.now() + 2 * HOUR).toISOString(), at: new Date().toISOString(), limit: 10 });
  assert.ok(doomed.hashes?.includes(h));
  await ledgerAsk(env, '30', { op: 'drop', hashes: [h] });
  assert.equal((await ledgerAsk(env, '300', { op: 'row', hash: h })).row, null, "the child's stale copy went with it");
  assert.equal(await chunkRow(env, h), null);
  assert.deepEqual(await countChunks(env, [h], 1, [h]), [h], 'a save cannot count the deleted bytes');
});

test("D1's rows from before the ledger are taken by their shard once, adding to what it counted since", async () => {
  const env = hub();
  const [old, both] = [H('4a', 1), H('4a', 2)];
  const t = new Date(0).toISOString();
  await env.DB.prepare(`INSERT INTO legacy_chunks (hash, size, created_at, spaces) VALUES (?, 7, ?, 2), (?, 9, ?, 1), (?, 3, ?, 1)`)
    .bind(old, t, both, t, H('4b'), t)
    .run();
  assert.deepEqual(
    [...(await chunkSizes(env, [old, both]))],
    [
      [old, 7],
      [both, 9],
    ],
  );
  assert.equal((await chunkRow(env, old))?.spaces, 2);
  const left = await env.DB.prepare(`SELECT hash FROM legacy_chunks`).all<{ hash: string }>();
  assert.deepEqual(
    left.results.map((r) => r.hash),
    [H('4b')],
    'only the shard asked lets its D1 rows go',
  );
  await countChunks(env, [both], 1, [both]);
  assert.equal((await chunkRow(env, both))?.spaces, 2);
});
