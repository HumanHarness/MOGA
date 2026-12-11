// The pixel oracle for the monkey (docs/decisions/render-graph.md, "Operations as states and actions"): random operations
// from test/monkey/catalogue.ts on the project in test/monkey/project.ts, and after each one every frame of the film
// rendered in a second project from an empty cache. A frame key names pixels: one key showing two different pictures,
// in any two revisions, is a key that missed an input (a stale frame the cache would serve). test/monkey.test.ts
// compares keys with a cold project's only, so a key that misses an input there misses it cold too, and passes.
// Keys that change while the pixels do not cost a render only; the test counts them, without failing.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { bakeFrameKeyer } from '../core/bake-key.ts';
import { frameRange } from '../core/core.ts';
import { createContext } from '../ops/context.ts';
import { frameKeys } from '../ops/frame-keys.ts';
import { registry } from '../ops/registry.ts';
import { COMPOSITIONS, monkeyProject, random } from './monkey/project.ts';
import { test } from './slow-test.ts';

const STEPS = Number(process.env.MONKEY_STEPS ?? 60);

test(`monkey pixels: over ${STEPS} random operations, no frame key shows two different pictures`, { timeout: 30 * 60_000 }, async () => {
  const media = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-monkey-clip-'));
  const clip = path.join(media, 'clip.mp4');
  // Every source frame differs (a frame counter over a test pattern), each a key frame so any `in` decodes exactly.
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=64x40:rate=4:duration=8',
    '-pix_fmt',
    'yuv420p',
    '-c:v',
    'libx264',
    '-g',
    '1',
    clip,
  ]);
  const p = await monkeyProject(clip);
  const cold = createContext(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-monkey-cold-')));
  fs.writeFileSync(path.join(cold.project.dir, 'moga.json'), JSON.stringify({ name: 'monkey cold' }));
  fs.mkdirSync(path.join(cold.project.dir, 'media'));
  fs.copyFileSync(clip, path.join(cold.project.dir, 'media', 'clip.mp4'));
  try {
    const r = random(Number(process.env.MONKEY_SEED ?? 7));
    // What each key has shown, and where first.
    const shown = { render: new Map<string, { pixels: string; at: string }>(), bake: new Map<string, { pixels: string; at: string }>() };
    let previous: { pixels: string[]; render: string[]; bake: string[] } | undefined;
    const extra = { render: 0, bake: 0, frames: 0 };
    for (let i = 0; i <= STEPS; i++) {
      // Step 0 is the project as made.
      const label = i === 0 ? 'the project as made' : (await p.step(r, i)).label;
      const c = p.ctx.project.compiled({ composition: 'film' });
      const ns = Array.from({ length: c.frames }, (_, n) => n);
      const keys = { render: frameKeys(c, ns, { scale: 1, quality: 97, alpha: true, dir: p.dir }), bake: ns.map(bakeFrameKeyer(c, 'light')) };
      // The nested composition first: the film names it.
      for (const name of [...COMPOSITIONS].reverse()) await registry.run('put_composition', { name, composition: JSON.parse(p.read(name)) }, cold);
      fs.rmSync(cold.renderer.cacheDir(), { recursive: true, force: true });
      const target = { composition: 'film' };
      const out = await cold.renderer.run(
        cold.renderer.renderToCache(target, { range: frameRange(cold.project.compiled(target)), scale: 1, quality: 97, alpha: true, workers: 1 }),
      );
      assert.equal(out.cached, 0);
      const pixels = out.files.map((f) =>
        createHash('sha256')
          .update(PNG.sync.read(fs.readFileSync(f)).data)
          .digest('hex'),
      );
      assert.equal(pixels.length, ns.length);
      for (const kind of ['render', 'bake'] as const)
        keys[kind].forEach((key, n) => {
          const before = shown[kind].get(key);
          if (before && before.pixels !== pixels[n])
            assert.fail(`${kind} key of frame ${n} after ${label} shows other pixels than it did after ${before.at}: the key misses an input`);
          if (!before) shown[kind].set(key, { pixels: pixels[n]!, at: `${label} (frame ${n})` });
        });
      if (previous && previous.pixels.length === pixels.length)
        pixels.forEach((px, n) => {
          if (px !== previous!.pixels[n]) return;
          extra.frames++;
          if (keys.render[n] !== previous!.render[n]) extra.render++;
          if (keys.bake[n] !== previous!.bake[n]) extra.bake++;
        });
      previous = { pixels, ...keys };
    }
    // Precision, for the record: of the frames whose pixels an operation left alone, how many it made render again.
    console.log(
      `monkey pixels: of ${extra.frames} frames an operation left unchanged, render keys changed for ${extra.render}, preview keys for ${extra.bake}`,
    );
  } finally {
    await p.ctx.renderer.close();
    await cold.renderer.close();
    p.remove();
    fs.rmSync(cold.project.dir, { recursive: true, force: true });
    fs.rmSync(media, { recursive: true, force: true });
  }
});
