// A graded frame is the same picture wherever a render starts (needs Chromium and ffmpeg; local `pnpm check`). Found by
// the pixel oracle (test/monkey-pixels.test.ts, seed 3, step 83): an adjustment element's canvas drew the page as the
// paint before it left it, so the first frame a render grabbed, and a frame where the picture changed, showed the
// frame before it under the grade.
import { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { frameRange } from '../core/core.ts';
import { monkeyMedia } from './monkey/media.ts';
import { monkeyProject, random } from './monkey/project.ts';
import { test } from './slow-test.ts';

const media = monkeyMedia();
const p = await monkeyProject(media.files);
after(async () => {
  await p.ctx.renderer.close();
  p.remove();
  fs.rmSync(media.dir, { recursive: true, force: true });
});

test('a graded film draws each frame the same from any first frame', { timeout: 300000 }, async () => {
  // the film as seed 3 leaves it after 82 steps: graded (an adjustment with a look), a film's own shots overlapping at
  // a cut, inline groups and nested compositions that grade too
  const r = random(3);
  for (let i = 1; i <= 82; i++) await p.step(r, i);
  const target = { composition: 'film' };
  const c = p.ctx.project.compiled(target);
  const frames = async (fromFrame: number) => {
    fs.rmSync(p.ctx.renderer.cacheDir(), { recursive: true, force: true });
    const range = { ...frameRange(c), fromFrame, toFrame: c.frames };
    const out = await p.ctx.renderer.run(p.ctx.renderer.renderToCache(target, { range, scale: 1, quality: 97, alpha: true, workers: 1 }));
    return out.files.map((f: string) => fs.readFileSync(f).toString('base64'));
  };
  const all = await frames(0);
  for (const from of [c.frames - 4, c.frames - 2, c.frames - 1])
    assert.ok(
      (await frames(from)).every((png, k) => png === all[from + k]),
      `a render from frame ${from} draws frames ${from} to ${c.frames - 1} otherwise than one from frame 0`,
    );
});
