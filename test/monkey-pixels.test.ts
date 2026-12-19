// The pixel oracle for the monkey (docs/decisions/render-graph.md, "Operations as states and actions"): random operations
// from test/monkey/catalogue.ts on the project in test/monkey/project.ts, and after each one every frame of the film
// rendered in a second project from an empty cache. A frame key names pixels: one key showing two different pictures,
// in any two revisions, is a key that missed an input (a stale frame the cache would serve). Two pictures differ when a
// pixel differs beyond anti-aliasing (pixelmatch): an edge Chromium composites otherwise is counted, not failed.
// test/monkey.test.ts compares keys with a cold project's only, so a key that misses an input there misses it cold too,
// and passes. Keys that change while the pixels do not cost a render only; the test counts them, without failing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { bakeFrameKeyer } from '../core/bake-key.ts';
import { frameKeys } from '../ops/frame-keys.ts';
import { ROOT } from './monkey/catalogue.ts';
import { monkeyMedia } from './monkey/media.ts';
import { monkeyProject, random } from './monkey/project.ts';
import { coldProject } from './monkey/cold.ts';
import { test } from './slow-test.ts';

const STEPS = Number(process.env.MONKEY_STEPS ?? 150);
const STRETCH = 15;

test(`monkey pixels: over ${STEPS} random operations, no frame key shows two different pictures`, { timeout: 30 * 60_000 }, async (t) => {
  const { dir: media, files } = monkeyMedia();
  const p = await monkeyProject(files);
  const oracle = coldProject(p);
  try {
    const r = random(Number(process.env.MONKEY_SEED ?? 7));
    // What each key has shown, and where first.
    type Shown = { pixels: string; png: PNG; at: string };
    const shown = { render: new Map<string, Shown>(), bake: new Map<string, Shown>() };
    let previous: { pixels: string[]; render: string[]; bake: string[] } | undefined;
    const extra = { render: 0, bake: 0, frames: 0 };
    const edges = { render: 0, bake: 0 };
    const step = async (i: number) => {
      // Step 0 is the project as made.
      const label = i === 0 ? 'the project as made' : (await p.step(r, i)).label;
      if (process.env.MONKEY_TRACE) console.log('TRACE', label);
      const c = p.ctx.project.compiled({ composition: ROOT });
      const ns = Array.from({ length: c.frames }, (_, n) => n);
      // Each in the theme the cold render draws: the film's own (bake and render take it when no theme is given).
      const keys = { render: frameKeys(c, ns, { scale: 1, quality: 97, alpha: true, dir: p.dir }), bake: ns.map(bakeFrameKeyer(c, c.meta.theme ?? 'light')) };
      const { cached, pngs, pixels, bytes } = await oracle.render(label);
      assert.equal(cached, 0);
      assert.equal(pixels.length, ns.length);
      for (const kind of ['render', 'bake'] as const)
        keys[kind].forEach((k, n) => {
          const key = kind === 'bake' ? k + ' ' + bytes : k;
          const before = shown[kind].get(key);
          if (before && before.pixels !== pixels[n]) {
            const { width: w, height: h } = pngs[n]!;
            // Pixels that differ, anti-aliased edges left out.
            // (a picture of another size differs everywhere: one key named two sizes)
            const differ =
              before.png.width === w && before.png.height === h ? pixelmatch(before.png.data, pngs[n]!.data, null, w, h, { threshold: 0.1 }) : w * h;
            // The same picture with an edge anti-aliased otherwise: the page's order of an element that is not live
            // then (a restack) can change how Chromium composites an edge.
            if (differ === 0) return void edges[kind]++;
            if (process.env.MONKEY_OUT) {
              fs.mkdirSync(process.env.MONKEY_OUT, { recursive: true });
              fs.writeFileSync(path.join(process.env.MONKEY_OUT, `${kind}-${n}-before.png`), PNG.sync.write(before.png));
              fs.writeFileSync(path.join(process.env.MONKEY_OUT, `${kind}-${n}-after.png`), PNG.sync.write(pngs[n]!));
            }
            assert.fail(
              `${kind} key of frame ${n} after ${label} shows other pixels than it did after ${before.at} (${differ} of ${w * h} differ beyond anti-aliasing): the key misses an input`,
            );
          }
          if (!before) shown[kind].set(key, { pixels: pixels[n]!, png: pngs[n]!, at: `${label} (frame ${n})` });
        });
      if (previous && previous.pixels.length === pixels.length)
        pixels.forEach((px, n) => {
          if (px !== previous!.pixels[n]) return;
          extra.frames++;
          if (keys.render[n] !== previous!.render[n]) extra.render++;
          if (keys.bake[n] !== previous!.bake[n]) extra.bake++;
        });
      previous = { pixels, ...keys };
    };
    // A stretch of steps is a test of its own, so `pnpm check` sees the walk moving (scripts/check-report.ts): on a slow
    // or busy computer the whole of it outlasts the time a suite may go without a test finishing.
    for (let from = 0, ok = true; ok && from <= STEPS; from += STRETCH) {
      const to = Math.min(from + STRETCH - 1, STEPS);
      ok = false;
      await t.test(`steps ${from} to ${to}`, { timeout: 30 * 60_000 }, async () => {
        for (let i = from; i <= to; i++) await step(i);
        ok = true;
      });
    }
    // Precision, for the record: of the frames whose pixels an operation left alone, how many it made render again.
    console.log(
      `monkey pixels: of ${extra.frames} frames an operation left unchanged, render keys changed for ${extra.render}, preview keys for ${extra.bake}`,
    );
    console.log(`monkey pixels: kept keys whose frame differed in anti-aliased edges only: render ${edges.render}, preview ${edges.bake}`);
  } finally {
    await p.ctx.renderer.close();
    await oracle.close();
    p.remove();
    fs.rmSync(media, { recursive: true, force: true });
  }
});
