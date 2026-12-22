import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { Download } from '../ops/download.ts';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-queue-'));
process.env.MOGA_HOME = home;
const { addLater, fetchLater } = await import('../ops/media-later.ts');
const { download, cancelDownload, downloadEvents, listDownloads, tuning } = await import('../ops/download.ts');

// Replay with MOGA_QUEUE_SEED=<number> node --test test/download-queue.test.ts.
// Operations: automatic fetch, manual fetch, finish an open body, cancel an open
// or queued group. The prefix forces saturation, preemption and a Range resume.
test('seeded download queue against held HTTP responses', { timeout: 20000 }, async (t) => {
  const seed = Number(process.env.MOGA_QUEUE_SEED ?? 2286);
  let state = seed;
  function pick<T>(items: T[]): T {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return items[Math.floor((state / 2 ** 32) * items.length)];
  }
  const trace: string[] = [];
  const listeners = downloadEvents.listenerCount('download');
  const old = tuning.progressMs;
  tuning.progressMs = 0;
  type File = {
    name: string;
    auto: boolean;
    bytes: Buffer;
    events: Download[];
    result: Promise<unknown>;
    offset: number;
    response?: http.ServerResponse;
    final?: Download;
  };
  const files = new Map<string, File>();
  const held = new Set<http.ServerResponse>();
  const server = http.createServer((req, res) => {
    const hash = req.url!.split('?')[0].split('sha256-')[1];
    const file = files.get(hash)!;
    assert.ok(!file.final, file.name);
    const n = file.offset;
    assert.equal(req.headers.range, n ? 'bytes=' + n + '-' : undefined);
    assert.equal(req.headers['if-range'], n ? '"v1"' : undefined);
    file.response = res;
    held.add(res);
    res.once('close', () => held.delete(res));
    const size = file.bytes.length;
    res.writeHead(n ? 206 : 200, { ETag: '"v1"', 'Content-Length': size - n, ...(n ? { 'Content-Range': 'bytes ' + n + '-' + (size - 1) + '/' + size } : {}) });
    res.write(file.bytes.subarray(n, n + 1));
    file.offset++;
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const hub = 'http://127.0.0.1:' + address.port;
  const live = () => [...files.values()].filter((f) => !f.final);
  const active = (f: File) => !!f.response && held.has(f.response);
  const last = (f: File) => f.events.at(-1)!;
  t.after(async () => {
    for (const f of live()) cancelDownload(last(f).id);
    server.close();
    server.closeAllConnections();
    await Promise.all([...files.values()].map((f) => f.result));
    tuning.progressMs = old;
    fs.rmSync(home, { recursive: true, force: true });
  });
  async function settled() {
    const pending = live();
    const urgent = pending.filter((f) => !f.auto).length;
    const count = urgent || Math.min(tuning.background, pending.length);
    const until = Date.now() + 4000;
    while (
      held.size !== count ||
      pending.filter(active).length !== count ||
      pending.some((f) =>
        active(f)
          ? !f.offset || last(f).received !== f.offset || last(f).status !== 'downloading' || (urgent && f.auto)
          : !f.auto || last(f).status !== 'queued',
      )
    ) {
      assert.ok(Date.now() < until, JSON.stringify(pending.map((f) => [f.name, active(f), last(f)])));
      await delay(5);
    }
    for (const [hash, f] of files) {
      const part = path.join(home, 'downloads', 'hub-' + hash.slice(0, 32) + '.part');
      if (f.final || !f.offset) assert.ok(!fs.existsSync(part));
      else assert.deepEqual(fs.readFileSync(part), f.bytes.subarray(0, f.offset));
      if (f.final) assert.equal(last(f), f.final);
      if (!f.final && !active(f)) assert.equal(last(f).rate, 0);
    }
  }
  async function start(auto: boolean) {
    const name = 'media/' + files.size + '.mp4';
    trace.push((auto ? 'auto ' : 'manual ') + name);
    const bytes = Buffer.alloc(64, files.size + 1);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    addLater(home, [{ path: name, size: bytes.length, from: { hub, package: 'sample', sha256, chunks: ['sha256-' + sha256] } }]);
    const events: Download[] = [];
    const result = fetchLater(home, { only: name, background: auto, onProgress: (d) => events.push(d) }).then(
      () => null,
      (e) => e,
    );
    const f = { name, auto, bytes, events, result, offset: 0 };
    files.set(sha256, f);
    await settled();
    return f;
  }
  async function end(f: File, cancel: boolean) {
    trace.push((cancel ? 'cancel ' : 'finish ') + f.name);
    if (cancel) cancelDownload(last(f).id);
    else f.response!.end(f.bytes.subarray(f.offset));
    const result = await f.result;
    if (cancel) assert.ok(result instanceof Error);
    else assert.equal(result, null);
    f.final = last(f);
    assert.deepEqual(
      listDownloads().find((d) => d.id === last(f).id),
      f.final,
    );
    assert.equal(last(f).status, cancel ? 'cancelled' : 'done');
    assert.deepEqual(
      f.events.map((d) => d.revision),
      f.events.map((_, i) => i + 1),
    );
    const file = path.join(home, f.name);
    if (cancel) assert.ok(!fs.existsSync(file));
    else assert.deepEqual(fs.readFileSync(file), f.bytes);
    await settled();
  }
  try {
    const a = await start(true);
    const resumed: File = await start(true);
    const queued = await start(true);
    assert.equal(queued.offset, 0);
    const [hash] = files.keys();
    const shared = download(hub + '/v1/chunks/sha256-' + hash + '?package=sample', { key: 'hub-' + hash.slice(0, 32), priority: 'later' });
    void shared.catch(() => {});
    assert.equal(downloadEvents.listenerCount('download'), listeners + 1);
    const manual = await start(false);
    await end(queued, true);
    await end(manual, false);
    assert.equal(a.offset, 2);
    await end(a, false);
    assert.deepEqual(Buffer.from(await shared), a.bytes);
    assert.equal(downloadEvents.listenerCount('download'), listeners);
    // The second background file resumed by Range too. Cancel its group
    // on the child's final notification, before the temporary file is moved.
    assert.equal(resumed.offset, 2);
    const previous = path.join(home, resumed.name);
    fs.writeFileSync(previous, 'previous');
    const cancelOnDone = (d: Download) => {
      if (d.status === 'done' && d.url.startsWith(hub + '/v1/chunks/')) cancelDownload(last(resumed).id);
    };
    downloadEvents.on('download', cancelOnDone);
    try {
      trace.push('cancel on final chunk ' + resumed.name);
      resumed.response!.end(resumed.bytes.subarray(resumed.offset));
      assert.ok((await resumed.result) instanceof Error);
    } finally {
      downloadEvents.off('download', cancelOnDone);
    }
    resumed.final = last(resumed);
    assert.equal(resumed.final.status, 'cancelled');
    assert.equal(fs.readFileSync(previous, 'utf8'), 'previous');
    assert.deepEqual(fs.readdirSync(path.dirname(previous)).sort(), [a.name, manual.name, resumed.name].map((name) => path.basename(name)).sort());
    await settled();
    // Both background slots must be usable again. Every later settle also
    // checks that the final cancelled revision never changes.
    await start(true);
    await start(true);
    for (let i = 0; i < 24; i++) {
      const pending = live();
      const op = !pending.length ? 'auto' : pick(pending.length >= 5 ? ['finish', 'cancel'] : ['auto', 'manual', 'finish', 'cancel']);
      if (op === 'auto' || op === 'manual') await start(op === 'auto');
      else await end(pick(op === 'finish' ? pending.filter(active) : pending), op === 'cancel');
    }
    while (live().length) await end(pick(live().filter(active)), false);
    assert.equal(held.size, 0);
    assert.equal(downloadEvents.listenerCount('download'), listeners);
    assert.deepEqual(fs.readdirSync(path.join(home, 'downloads')), []);
    assert.ok(listDownloads().every((d) => ['done', 'cancelled'].includes(d.status)));
  } catch (cause) {
    throw new Error('MOGA_QUEUE_SEED=' + seed + ' ' + trace.join(', '), { cause });
  }
});
