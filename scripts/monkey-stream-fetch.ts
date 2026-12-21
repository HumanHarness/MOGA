// node scripts/monkey-stream-fetch.ts large 2298 2299
// Save a synthetic project on the local Hub. Each fresh process opens the whole
// project, then replaces a clip repeatedly via a loopback fault server.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';

process.env.MOGA_FILE_MANAGER = 'off';
process.env.MOGA_KEY_STORE = 'file';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-stream-'));
process.env.MOGA_HOME = root;
process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
const { largeProject, seeded } = await import('../test/large-project.ts');
const { scaleHub, sampler, TOKEN } = await import('../test/sync-scale.ts');
const { CHUNK, cloudSave, cloudOpen, hashFile } = await import('../ops/cloud.ts');
const { fetchPlaced } = await import('../ops/cloud-fetch.ts');
const { listDownloads, tuning } = await import('../ops/download.ts');
const rel = 'media/large/l0.mp4';
const actions = ['cut', 'short', 'missing', 'corrupt', 'whole', 'cancel', 'close', 'reconnect', 'exhaust'] as const;
const [mode, ...args] = process.argv.slice(2);

async function client(project: string, url: string, seed: number, expected: string) {
  assert.match(process.env.MOGA_HUB_URL ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
  process.env.MOGA_HUB_TOKEN = TOKEN;
  const random = seeded(seed);
  const { dir } = await cloudOpen(project);
  const file = path.join(dir, rel);
  const f = hashFile(file, rel, {});
  assert.equal(f.sha256, expected);
  const downloads = path.join(root, 'downloads');
  const work = path.join(root, 'replace');
  fs.mkdirSync(work);
  const target = path.join(work, 'clip');
  tuning.retries = 1;
  tuning.progressMs = 0;
  tuning.backoffMs = 10;
  const remaining = [...actions];
  const peak = sampler();
  const collect = async () => {
    for (let i = 0; i < 3; i++) {
      await tick();
      global.gc!();
    }
    return process.memoryUsage();
  };
  const before = await collect();
  try {
    while (remaining.length) {
      const action = remaining.splice(Math.floor(random() * remaining.length), 1)[0]!;
      const at = action === 'close' ? f.chunks.length - 1 : 1 + Math.floor(random() * (f.chunks.length - 1));
      const controller = new AbortController();
      fs.writeFileSync(target, 'old');
      const source = {
        url: (c: string) => url + '/' + action + '/' + at + '/' + f.chunks.indexOf(c),
        key: (c: string) => c,
      };
      const wrong = action === 'whole' ? { ...f, sha256: f.chunks[0]! } : f;
      const pending = fetchPlaced([target], rel, wrong, source, {
        signal: controller.signal,
        onProgress(d) {
          if (action === 'close' && d.status === 'done' && d.url.endsWith('/' + at)) controller.abort(new Error('closed'));
          if (action === 'cancel' && d.received > 0 && d.url.endsWith('/' + at)) controller.abort(new Error('cancelled'));
        },
      });
      if (action === 'cut' || action === 'reconnect') {
        await pending;
        assert.equal(hashFile(target, rel, {}).sha256, expected);
      } else {
        await assert.rejects(
          pending,
          { exhaust: /kept/, short: /sha256/, missing: /404/, corrupt: /sha256/, whole: /did not arrive whole/, cancel: /cancelled/, close: /closed/ }[action],
        );
        assert.equal(fs.readFileSync(target, 'utf8'), 'old');
        if (action === 'exhaust') {
          assert.deepEqual(fs.readdirSync(work), ['clip']);
          const name = f.chunks[at]!;
          assert.deepEqual(fs.readdirSync(downloads).sort(), [name + '.json', name + '.part']);
          assert.ok(fs.statSync(path.join(downloads, name + '.part')).size > 0);
          await fetchPlaced([target], rel, f, source);
          assert.equal(hashFile(target, rel, {}).sha256, expected);
        }
      }
      assert.deepEqual(fs.readdirSync(work), ['clip']);
      assert.deepEqual(fs.readdirSync(downloads), []);
      assert.ok(listDownloads().every((d) => ['done', 'failed', 'cancelled'].includes(d.status)));
      console.log({ seed, action, at });
    }
    const after = await collect();
    console.log({ seed, before, after });
    assert.ok(after.arrayBuffers < before.arrayBuffers + CHUNK, 'a full chunk remained after GC');
  } finally {
    console.log(peak.stop());
  }
}

async function run(scale: 'medium' | 'large', seeds: number[]) {
  const hub = await scaleHub();
  try {
    const made = await largeProject({ dir: path.join(root, 'source'), scale, seed: seeds[0] });
    console.log(made.stats);
    const { project } = await cloudSave(made.dir, 'stream');
    const file = path.join(made.dir, rel);
    const f = hashFile(file, rel, {});
    for (const seed of seeds) {
      let exhausted = 0,
        reconnects = 0,
        sockets = 0,
        ranges = 0,
        requests = 0;
      const server = http.createServer((req, res) => {
        const [, action, at, index] = req.url!.split('/');
        const start = Number(index) * CHUNK;
        const size = Math.min(CHUNK, f.size - start);
        const offset = Number(req.headers.range?.match(/^bytes=(\d+)-$/)?.[1] ?? 0);
        const fault = at === index && !offset;
        requests++;
        if (fault && action === 'reconnect' && ++reconnects === 1) {
          res.writeHead(503, { Connection: 'close' }).end();
          return;
        }
        if (fault && action === 'missing') {
          res.writeHead(404).end();
          return;
        }
        if (offset) {
          ranges++;
          res.writeHead(206, { 'Content-Range': `bytes ${offset}-${size - 1}/${size}`, 'Content-Length': size - offset });
        } else if (fault && action === 'short') {
          res.writeHead(200, { 'Content-Length': 7 }).end('partial');
          return;
        } else if (fault && action === 'corrupt') {
          res.writeHead(200, { 'Content-Length': size }).end(Buffer.alloc(size));
          return;
        } else res.writeHead(200, { 'Content-Length': size });
        const cut = (fault && action === 'cut') || (action === 'exhaust' && at === index && ++exhausted <= 2);
        const input = fs.createReadStream(file, { start: start + offset, end: start + (cut ? offset + Math.floor((size - offset) / 2) : size) - 1 });
        res.once('close', () => input.destroy());
        input.on('error', (e) => res.destroy(e));
        input.pipe(res, { end: !cut });
        if (cut) input.once('end', () => res.destroy());
      });
      server.on('connection', (socket) => {
        sockets++;
        socket.once('close', () => sockets--);
      });
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      try {
        const addr = server.address();
        assert.ok(addr && typeof addr === 'object');
        const child = spawn(
          process.execPath,
          ['--expose-gc', import.meta.filename, 'client', project, 'http://127.0.0.1:' + addr.port, String(seed), f.sha256],
          { stdio: 'inherit', windowsHide: true },
        );
        const [code] = await once(child, 'close');
        assert.equal(code, 0);
        await tick();
        assert.equal(sockets, 0);
        assert.equal(ranges, 3);
        assert.equal(exhausted, 3);
        assert.equal(reconnects, 2);
        console.log({ seed, requests, ranges, reconnects, exhausted, sockets });
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  } finally {
    await hub.close();
  }
}
if (mode === 'client') await client(args[0]!, args[1]!, Number(args[2]), args[3]!);
else {
  assert.ok(mode === 'medium' || mode === 'large');
  await run(mode, args.length ? args.map(Number) : [2298]);
}
