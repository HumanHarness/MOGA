import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { bakedFramePath } from '../ops/engine-baked.ts';
import { bakeBudget } from '../ops/disk-budget.ts';
import { createHandler, listen } from '../server/http.ts';
import { tmpProject } from './helpers.ts';

for (const inTab of [false, true])
  test(`baked HTTP acknowledgements (inTab=${inTab})`, async (t) => {
    const { project } = createContext(tmpProject());
    const server = await listen(createHandler(project, { inTab }));
    t.after(
      () =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        }),
    );
    const port = (server.address() as { port: number }).port;
    const name = 'a'.repeat(32) + '.rgba.z';
    const file = bakedFramePath(project.dir, name)!;
    const folder = path.dirname(file);
    fs.mkdirSync(folder, { recursive: true });
    const url = `http://127.0.0.1:${port}/baked/engine/${name}`;
    const put = async () => {
      // the film has stood as it does since before every frame here
      const r = await fetch(url, { method: 'PUT', body: 'good', headers: { 'x-moga-since': '1' } });
      await r.arrayBuffer();
      return r.status;
    };
    const read = async () => {
      const r = await fetch(url);
      const body = await r.text();
      return r.ok ? body : null;
    };
    const operations = ['prune', 'corrupt', 'same', 'partial', 'retry'] as const;
    let seed = 2279;
    const steps = [...operations, ...Array.from({ length: 30 }, () => operations[(seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % operations.length]!)];
    let ahead = 0;
    for (const op of steps) {
      fs.rmSync(file, { force: true });
      const other = path.join(folder, 'b'.repeat(32) + '.rgba.z');
      const write = fs.writeFileSync;
      const stat = fs.promises.stat;
      const now = Date.now;
      const old = op === 'same' ? 'good' : op === 'corrupt' ? 'oops' : null;
      if (old) {
        write(file, old);
        if (process.platform === 'win32') fs.chmodSync(file, 0o444);
        else
          t.mock.method(fs, 'renameSync', () => {
            throw new Error('locked');
          });
      }
      if (op === 'partial')
        t.mock.method(fs, 'writeFileSync', (p: string, ...args: unknown[]) => {
          if (!String(p).endsWith('.part')) return Reflect.apply(write, fs, [p, ...args]);
          write(p, 'g');
          throw new Error('short write');
        });
      if (op === 'prune') {
        // A newer frame of the same film fills the budget without allocating gigabytes in the test. Another process
        // wrote it: half a minute later it is seen.
        write(other, 'b');
        fs.utimesSync(other, new Date(), new Date(Date.now() + 60000));
        ahead += 31_000;
        t.mock.method(Date, 'now', () => now() + ahead);
        t.mock.method(fs.promises, 'stat', async (p: string, ...args: unknown[]) => {
          const s = await Reflect.apply(stat, fs.promises, [p, ...args]);
          if (p === other) s.size = bakeBudget(project.dir, inTab);
          return s;
        });
      }
      let status;
      try {
        status = await put();
      } finally {
        t.mock.restoreAll();
        if (old) fs.chmodSync(file, 0o666);
        fs.rmSync(other, { force: true });
      }
      const expected = op === 'retry' ? 'good' : old;
      assert.equal(await read(), expected, op);
      assert.equal(status === 204, expected === 'good', op);
      if (expected !== 'good') assert.ok(status >= 400, op);
      assert.deepEqual(
        fs.readdirSync(folder).filter((n) => n.endsWith('.part')),
        [],
        op,
      );
      assert.equal(await put(), 204, op);
      assert.equal(await read(), 'good', op);
    }
  });
for (const inTab of [false, true])
  test(`a baked GET closes the file before its last byte (inTab=${inTab})`, async (t) => {
    const { project } = createContext(tmpProject());
    const server = await listen(createHandler(project, { inTab }));
    t.after(
      () =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        }),
    );
    const port = (server.address() as { port: number }).port;
    const name = 'a'.repeat(32) + '.rgba.z';
    const file = bakedFramePath(project.dir, name)!;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const url = `http://127.0.0.1:${port}/baked/engine/${name}`;
    const open = fs.promises.open;
    let mode = 'delay',
      opened = 0,
      closed = 0;
    t.mock.method(fs.promises, 'open', async (...args: Parameters<typeof open>) => {
      const handle = await open(...args);
      if (args[0] !== file) return handle;
      opened++;
      const close = handle.close.bind(handle);
      const fault = mode;
      handle.close = async () => {
        if (fault === 'delay') await new Promise((resolve) => setTimeout(resolve, 35));
        await close();
        closed++;
        if (fault === 'close') throw new Error('failed close');
      };
      if (fault === 'short' || fault === 'read')
        t.mock.method(handle, 'read', async () => {
          if (fault === 'read') throw new Error('failed read');
          return { bytesRead: 0 };
        });
      return handle;
    });
    for (const size of [0, 4, 65536, 196613]) {
      const bytes = Buffer.alloc(size, 71);
      fs.writeFileSync(file, bytes);
      for (const method of ['HEAD', 'GET']) {
        const before = closed;
        const res = await fetch(url, { method });
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('content-length'), String(size));
        assert.equal(res.headers.get('cache-control'), 'no-store');
        assert.deepEqual(Buffer.from(await res.arrayBuffer()), method === 'GET' ? bytes : Buffer.alloc(0));
        assert.equal(closed, before + 1);
        assert.equal(opened, closed);
      }
      const saved = await fetch(url, { method: 'PUT', body: 'good' });
      assert.equal(saved.status, 204);
    }
    const released = async () => {
      for (let i = 0; i < 100 && opened !== closed; i++) await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(opened, closed);
    };
    for (mode of ['short', 'read', 'close']) {
      fs.writeFileSync(file, Buffer.alloc(196613, 17));
      const ok = await fetch(url)
        .then(async (res) => {
          await res.arrayBuffer();
          return res.ok;
        })
        .catch(() => false);
      assert.equal(ok, false, mode);
      await released();
    }
    mode = 'cancel';
    fs.writeFileSync(file, Buffer.alloc(4 * 1024 * 1024, 23));
    const res = await fetch(url);
    await res.body!.cancel();
    await released();
  });
