import type { Download } from '../ops/download.ts';
// Downloads (ops/download.ts): progress, resuming a cut connection with a Range request, retries, the integrity check,
// cancelling and leaving nothing behind, against a server on this computer that misbehaves on purpose.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const { addLater, fetchLater } = await import('../ops/media-later.ts');
const { download, cancelDownload, listDownloads, tuning } = await import('../ops/download.ts');
Object.assign(tuning, { backoffMs: 5, maxBackoffMs: 20, stallMs: 300, progressMs: 0 });

const FILE = crypto.randomBytes(256 * 1024);
const SHA = crypto.createHash('sha256').update(FILE).digest('hex');
const ETAG = '"v1"';

type Plan = {
  /** per request number (0 = first): cut the connection after this many bytes */
  cut?: (n: number) => number | undefined;
  /** per request number: answer this status instead */
  status?: (n: number) => number | undefined;
  /** ignore Range */
  noRange?: boolean;
  /** stop sending (without closing) after this many bytes, on the first request */
  stallAt?: number;
  /** bytes per write and ms between writes */
  slow?: [number, number];
};
let plan: Plan = {};
let requests: { range?: string; ifRange?: string }[] = [];
beforeEach(() => {
  plan = {};
  requests = [];
  Object.assign(tuning, { retries: 5 });
});

const server = http.createServer(async (req, res) => {
  const n = requests.length;
  requests.push({ range: req.headers.range, ifRange: req.headers['if-range'] as string | undefined });
  const status = plan.status?.(n);
  if (status) {
    res.writeHead(status, { 'content-type': 'application/json', ...(status === 429 ? { 'retry-after': '0' } : {}) });
    return res.end(JSON.stringify({ error: `planned ${status}` }));
  }
  if (req.url === '/missing') {
    res.writeHead(404, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: 'no such package' }));
  }
  const m = /^bytes=(\d+)-$/.exec(req.headers.range ?? '');
  const from = m && !plan.noRange && (!req.headers['if-range'] || req.headers['if-range'] === ETAG) ? Number(m[1]) : 0;
  const body = FILE.subarray(from);
  res.writeHead(from ? 206 : 200, {
    'content-length': body.length,
    etag: ETAG,
    'accept-ranges': 'bytes',
    ...(from ? { 'content-range': `bytes ${from}-${FILE.length - 1}/${FILE.length}` } : {}),
  });
  const cut = plan.cut?.(n);
  if (cut !== undefined) {
    res.write(body.subarray(0, cut));
    return setTimeout(() => res.destroy(), 20);
  }
  if (plan.stallAt !== undefined && n === 0) {
    res.write(body.subarray(0, plan.stallAt));
    return; // never ends: the client must give up on it
  }
  if (plan.slow) {
    const [size, ms] = plan.slow;
    for (let i = 0; i < body.length && !res.destroyed; i += size) {
      res.write(body.subarray(i, i + size));
      await new Promise((r) => setTimeout(r, ms));
    }
    return res.end();
  }
  res.end(body);
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
after(() => server.close());
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const parts = () => fs.readdirSync(path.join(process.env.MOGA_HOME!, 'downloads'));

test('a whole download reports progress, is checked and leaves nothing behind', async () => {
  const seen: number[] = [];
  const b = await download(`${base}/a`, { sha256: SHA, onProgress: (d) => seen.push(d.received) });
  assert.equal(Buffer.compare(Buffer.from(b), FILE), 0);
  assert.ok(seen.length > 1 && seen.at(-1) === FILE.length, 'progress up to the whole file');
  assert.deepEqual(parts(), []);
  assert.equal(listDownloads()[0].status, 'done');
});

test('a cut connection continues from where it stopped with a Range request', async () => {
  plan.cut = (n) => (n < 2 ? 50_000 : undefined);
  const statuses: string[] = [];
  const b = await download(`${base}/b`, { sha256: SHA, onProgress: (d) => statuses.push(d.status) });
  assert.equal(Buffer.compare(Buffer.from(b), FILE), 0);
  assert.equal(requests.length, 3);
  assert.equal(requests[0].range, undefined);
  assert.match(requests[1].range!, /^bytes=\d+-$/);
  assert.equal(requests[1].ifRange, ETAG);
  assert.ok(Number(/\d+/.exec(requests[2].range!)![0]) > Number(/\d+/.exec(requests[1].range!)![0]), 'each try asks for less');
  assert.ok(statuses.includes('retrying'));
  assert.deepEqual(parts(), []);
});

test('busy and failing servers are tried again; a 4xx is not', async () => {
  plan.status = (n) => [503, 429, 502][n];
  const b = await download(`${base}/c`, { sha256: SHA });
  assert.equal(b.length, FILE.length);
  assert.equal(requests.length, 4);
  requests = [];
  plan = {};
  await assert.rejects(download(`${base}/missing`), /no such package/);
  assert.equal(requests.length, 1, 'a 404 is asked once');
});

test('a server that ignores Range starts over and still ends whole', async () => {
  plan = { noRange: true, cut: (n) => (n === 0 ? 70_000 : undefined) };
  const b = await download(`${base}/d`, { sha256: SHA });
  assert.equal(Buffer.compare(Buffer.from(b), FILE), 0);
});

test('a stalled connection is given up on and resumed', async () => {
  plan.stallAt = 30_000;
  const b = await download(`${base}/e`, { sha256: SHA });
  assert.equal(b.length, FILE.length);
  assert.match(requests[1].range ?? '', /^bytes=30000-$/);
});

test('a download that failed every try keeps its part, and the next call continues it', async () => {
  tuning.retries = 1;
  plan.cut = (n) => (n < 2 ? 40_000 : undefined);
  await assert.rejects(download(`${base}/f`, { sha256: SHA }), /after 2 tries.*kept: trying again continues/);
  assert.equal(parts().length, 2, 'the part and what it is');
  const b = await download(`${base}/f`, { sha256: SHA });
  assert.equal(Buffer.compare(Buffer.from(b), FILE), 0);
  assert.equal(requests[2].range, 'bytes=80000-');
  assert.deepEqual(parts(), []);
});

test('a file that is not what was asked for is refused; a pieced one is downloaded once more first', async () => {
  await assert.rejects(download(`${base}/g`, { sha256: 'sha256-' + '0'.repeat(64) }), /sha256 does not match/);
  assert.equal(requests.length, 1, 'in one piece, asking again would bring the same bytes');
  requests = [];
  plan.cut = (n) => (n === 0 ? 10_000 : undefined);
  let checks = 0;
  await assert.rejects(
    download(`${base}/h`, {
      check: () => {
        checks++;
        throw new Error('bad');
      },
    }),
    /damaged: bad/,
  );
  assert.equal(checks, 2);
  assert.deepEqual(parts(), []);
});

test('the size and a limit are held to', async () => {
  await assert.rejects(download(`${base}/i`, { size: 10 }), /not the 10 expected/);
  await assert.rejects(download(`${base}/j`, { maxBytes: 1000 }), /too large/);
  assert.deepEqual(parts(), []);
});

test('a download can be cancelled, and the same file asked twice is one download', async () => {
  plan.slow = [4096, 5];
  let id = '';
  const p = download(`${base}/k`, { label: 'pack', onProgress: (d) => (id = d.id) });
  const twin = download(`${base}/k`);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(listDownloads().filter((d) => d.status === 'downloading' || d.status === 'retrying').length, 1);
  cancelDownload(id);
  await assert.rejects(p, { code: 'download/cancelled' });
  await assert.rejects(twin, /cancelled/);
  assert.equal(listDownloads().find((d) => d.id === id)?.status, 'cancelled');
  assert.deepEqual(parts(), []);
  const ac = new AbortController();
  const q = download(`${base}/l`, { signal: ac.signal });
  setTimeout(() => ac.abort(), 30);
  await assert.rejects(q, /cancelled|abort/i);
  assert.deepEqual(parts(), []);
});

test('one a person asks for pauses a background one, which then goes on from where it stopped', async () => {
  plan.slow = [4096, 5];
  const order: string[] = [];
  const statuses: string[] = [];
  const later = download(`${base}/bg`, { sha256: SHA, priority: 'later', onProgress: (d) => statuses.push(d.status) }).then((b) => {
    order.push('later');
    return b;
  });
  await new Promise((r) => setTimeout(r, 60));
  const now = download(`${base}/fg`, { sha256: SHA, priority: 'now' }).then((b) => {
    order.push('now');
    return b;
  });
  const [a, b] = await Promise.all([later, now]);
  assert.deepEqual(order, ['now', 'later'], 'the one asked for ends first');
  assert.equal(Buffer.compare(Buffer.from(a), FILE), 0);
  assert.equal(Buffer.compare(Buffer.from(b), FILE), 0);
  assert.ok(statuses.includes('queued'), 'the background one says it waits');
  assert.ok(
    requests.some((r) => r.range && r.range !== 'bytes=0-'),
    'it went on with a Range request, keeping what it had',
  );
  assert.deepEqual(parts(), []);
});

test('downloads a person waits for are never held behind each other: opening a project of many files stays one round trip deep', async () => {
  const statuses: string[] = [];
  const all = Array.from({ length: 12 }, (_, i) => download(`${base}/many-${i}`, { sha256: SHA, onProgress: (d) => statuses.push(d.status) }));
  for (const b of await Promise.all(all)) assert.equal(Buffer.compare(Buffer.from(b), FILE), 0);
  assert.ok(!statuses.includes('queued'), 'none of them waited for another');
  assert.deepEqual(parts(), []);
});

function pendingClip() {
  const dir = fs.mkdtempSync(path.join(process.env.MOGA_HOME!, 'later-'));
  const file = 'media/clip.mp4';
  addLater(dir, [{ path: file, size: FILE.length, from: { hub: base, package: 'sample', sha256: SHA, chunks: ['sha256-' + SHA] } }]);
  return { dir, file };
}

test('a background path waits at zero bytes, can be cancelled by group id and fetched manually while busy', async (t) => {
  const stall = tuning.stallMs;
  tuning.stallMs = 5000;
  t.after(() => {
    tuning.stallMs = stall;
  });
  const { dir, file } = pendingClip();
  plan.stallAt = 1024;
  let ready!: (id: string) => void;
  const busy = new Promise<string>((resolve) => (ready = resolve));
  const urgent = download(base + '/busy', {
    onProgress: (d) => {
      if (d.received) ready(d.id);
    },
  });
  const stopped = assert.rejects(urgent, /cancelled/);
  const id = await busy;
  try {
    const events: Download[] = [];
    const fetch = fetchLater(dir, {
      only: file,
      background: true,
      onProgress: (d) => {
        events.push(d);
        if (d.status === 'queued') cancelDownload(d.id);
      },
    });
    await assert.rejects(fetch, { code: 'download/cancelled' });
    assert.ok(events.some((d) => d.url === 'later:' + file && d.status === 'queued' && d.received === 0));
    assert.equal(events.at(-1)?.status, 'cancelled');
    assert.equal(requests.length, 1);
    assert.equal(fs.existsSync(path.join(dir, file)), false);
    await fetchLater(dir, { only: file });
    assert.deepEqual(fs.readFileSync(path.join(dir, file)), FILE);
  } finally {
    cancelDownload(id);
    await stopped;
  }
});

test('a paused media group reports queued and resumes at its saved byte', async () => {
  const { dir, file } = pendingClip();
  plan.stallAt = 4096;
  const events: Download[] = [];
  let urgent: Promise<Uint8Array> | undefined;
  await fetchLater(dir, {
    onProgress: (d) => {
      events.push(d);
      if (d.received && !urgent) urgent = download(base + '/foreground');
    },
  });
  await urgent;
  const paused = events.findIndex((d) => d.status === 'queued' && d.received === 4096 && d.rate === 0);
  assert.ok(paused >= 0);
  assert.ok(events.slice(paused + 1).some((d) => d.status === 'downloading' && d.received === 4096));
  assert.equal(requests.at(-1)?.range, 'bytes=4096-');
  assert.equal(events.at(-1)?.received, FILE.length);
  assert.deepEqual(fs.readFileSync(path.join(dir, file)), FILE);
});
