import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';
import { createContext } from '../../ops/context.ts';

const project = path.resolve(process.argv[2]);
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'moga-frame-render-'));
const rows = [];
try {
  for (let round = 0; round < 5; round++) {
    for (const workers of round % 2 ? [2, 1] : [1, 2]) {
      const dir = path.join(root, round + '-' + workers);
      await fs.cp(project, dir, { recursive: true, filter: (p) => !['out', '.git'].includes(path.basename(p)) });
      const ctx = createContext(dir);
      try {
        const target = { composition: 'promo' };
        const options = {
          range: { fromFrame: 120, toFrame: 150, from: 4, to: 5, frames: 30 },
          scale: 0.25,
          theme: 'light',
          preview: { previewScale: 0.25, motion: 'off', group: 'world' },
          quality: 97,
          workers,
          alpha: true,
        };
        const render = () => ctx.renderer.run(ctx.renderer.renderToCache(target, options));
        const start = performance.now();
        const cold = await render();
        const coldMs = performance.now() - start;
        const hotStart = performance.now();
        const hot = await render();
        const hotMs = performance.now() - hotStart;
        const hashes = [];
        for (const file of hot.files) {
          const png = PNG.sync.read(await fs.readFile(file));
          hashes.push(createHash('sha256').update(png.data).digest('hex'));
        }
        assert.equal(cold.rendered, 30);
        assert.equal(hot.cached, 30);
        if (rows.length) assert.deepEqual(hashes, rows[0].hashes);
        rows.push({ round, workers, coldMs, hotMs, rendered: cold.rendered, reused: hot.cached, hashes });
        console.log(round, workers, cold.rendered, hot.cached, Math.round(coldMs));
      } finally {
        await ctx.renderer.close();
      }
      await fs.writeFile('out/frame-render.json', JSON.stringify(rows, null, 2));
    }
  }
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
