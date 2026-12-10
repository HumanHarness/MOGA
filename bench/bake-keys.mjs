// From a checkout with dependencies installed, compare the same project on two revisions:
//   node bench/bake-keys.mjs /path/to/baseline /path/to/candidate
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dirs = process.argv.slice(2);
assert.equal(dirs.length, 2, 'supply two checkout paths');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-key-bench-'));
process.env.MOGA_HOME = path.join(tmp, 'home');
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
async function prepare(dir, index) {
  const load = (file) => import(pathToFileURL(path.resolve(dir, file)).href);
  const { createContext } = await load('ops/context.ts');
  const { registry } = await load('ops/registry.ts');
  const { bakeSeconds, bakeFrameKeyer, bakeSegmentKeyer, projectBakeKeys } = await load('core/bake-key.ts');
  const project = path.join(tmp, String(index));
  fs.cpSync(path.join(dir, 'examples/sample'), project, { recursive: true });
  const ctx = createContext(project);
  const target = { composition: 'moga-promo' };
  const c = ctx.project.compiled(target);
  const seconds = bakeSeconds(c);
  const key = bakeSegmentKeyer(c, c.meta.theme);
  // Status only lists the filenames. Encoding and decoding are covered by the render regressions.
  const folder = path.join(ctx.outDir, 'baked');
  fs.mkdirSync(folder, { recursive: true });
  for (let s = 0; s < seconds; s++) fs.writeFileSync(path.join(folder, key(s) + '.mp4'), '');
  return {
    status: async () => {
      const result = await registry.run('bake_status', { ...target, keys: true }, ctx);
      assert.equal(result.baked.length, seconds);
      return result;
    },
    // The segment lookup followed by the desktop encoder's preview-key lookup. A new immutable
    // snapshot per scan prevents reuse from a previous scan. The separate PNG key and I/O are excluded.
    scan: () => {
      const revision = { ...c };
      const keys = projectBakeKeys
        ? projectBakeKeys(revision, c.meta.theme)
        : { frame: bakeFrameKeyer(revision, c.meta.theme), segment: bakeSegmentKeyer(revision, c.meta.theme) };
      const values = [];
      for (let s = 0; s < seconds; s++) {
        values.push(keys.segment(s));
        for (let n = s * c.meta.fps; n < Math.min((s + 1) * c.meta.fps, c.frames); n++) values.push(keys.frame(n));
      }
      return values;
    },
  };
}
const sides = [await prepare(dirs[0], 0), await prepare(dirs[1], 1)];
for (let pass = 0; pass < 12; pass++) {
  for (const trial of ['status', 'scan']) {
    const values = [],
      ms = [];
    for (const i of pass % 2 ? [1, 0] : [0, 1]) {
      const t = performance.now();
      values[i] = await sides[i][trial]();
      ms[i] = performance.now() - t;
    }
    assert.deepEqual(values[0], values[1]);
    console.log(JSON.stringify({ pass, trial, ms }));
  }
}
