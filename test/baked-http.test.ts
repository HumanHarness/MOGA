import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { bakedFramePath } from '../ops/engine-baked.ts';
import { BAKE_BUDGET } from '../ops/disk-budget.ts';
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
      const r = await fetch(url, { method: 'PUT', body: 'good' });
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
    for (const op of steps) {
      fs.rmSync(file, { force: true });
      const other = path.join(folder, 'b'.repeat(32) + '.rgba.z');
      const write = fs.writeFileSync;
      const stat = fs.statSync;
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
        // A newer frame fills the budget without allocating gigabytes in the test.
        write(other, 'b');
        fs.utimesSync(other, new Date(), new Date(Date.now() + 60000));
        t.mock.method(fs, 'statSync', (p: string, ...args: unknown[]) => {
          const s = Reflect.apply(stat, fs, [p, ...args]);
          if (p === other) s.size = BAKE_BUDGET;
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
