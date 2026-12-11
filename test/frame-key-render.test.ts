// Exercise the PNG frame cache used to bake preview seconds. Each revision is also rendered in
// an independent project with an empty cache, so a false hit cannot supply its own expected pixels.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { PNG } from 'pngjs';
import { bakeFrameKeyer, bakeSeconds, bakeSegmentKeyer } from '../core/bake-key.ts';
import { frameRange } from '../core/core.ts';
import type { Doc, Layer } from '../core/types.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { tmpProject } from './helpers.ts';
import { test } from './slow-test.ts';

const meta = { width: 96, height: 64, fps: 30, duration: 3, background: '#ffffff' };
const film = (layers: Layer[]): Doc => ({
  version: 2,
  meta,
  elements: [{ id: 'panel', type: 'shape', props: { x: 26, y: 36, w: 40, h: 36, fill: '#393939' } }, ...layers],
});
const box = (more: Partial<Layer> = {}): Layer => ({ id: 'box', type: 'shape', props: { x: 32, y: 32, w: 20, h: 12, fill: '#ffc600' }, ...more });
const pulse = (prop: string, rest: number, peak: number, n = 45): Layer['anim'] => [
  { prop, at: n - 1 + 'f', from: rest, to: peak, ease: 'linear', dur: 1 / 30 },
  { prop, at: n + 'f', from: peak, to: rest, ease: 'linear', dur: 1 / 30 },
];
type Revision = { film: Doc; child?: Doc; media?: Record<string, string> };
const at = <T>(xs: T[], ys: T[], same = (a: T, b: T) => a === b) => xs.flatMap((x, n) => (same(x, ys[n]!) ? [] : [n]));
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => i + from);

async function render(ctx: ReturnType<typeof createContext>, rev: Revision) {
  if (rev.child) await registry.run('put_composition', { name: 'source', composition: rev.child }, ctx);
  for (const [name, file] of Object.entries(rev.media ?? {})) {
    fs.mkdirSync(path.join(ctx.project.dir, 'media'), { recursive: true });
    // Copied once per project: copying again would be a file replaced in place, which renders again (frame-keys.ts).
    const to = path.join(ctx.project.dir, 'media', name);
    if (!fs.existsSync(to)) fs.copyFileSync(file, to);
  }
  const target = { composition: 'film' };
  await registry.run('put_composition', { name: 'film', composition: rev.film }, ctx);
  const c = ctx.project.compiled(target);
  const r = await ctx.renderer.run(ctx.renderer.renderToCache(target, { range: frameRange(c), scale: 1, quality: 97, alpha: true, workers: 1 }));
  assert.equal(r.files.length, 90);
  return {
    cached: r.cached,
    pixels: r.files.map((f) => PNG.sync.read(fs.readFileSync(f)).data),
    renderKeys: r.files.map((f) => path.basename(f)),
    bakeKeys: range(0, c.frames).map(bakeFrameKeyer(c, 'light')),
    seconds: range(0, bakeSeconds(c)).map(bakeSegmentKeyer(c, 'light')),
  };
}

function compare(name: string, before: Revision, after: Revision, pixels: number[], keys = pixels, undo = false) {
  test(name, async () => {
    const hot = createContext(tmpProject());
    const cold = createContext(tmpProject());
    try {
      const a = await render(hot, before);
      const b = await render(hot, after);
      const fresh = await render(cold, after);
      assert.equal(a.cached, 0);
      assert.equal(fresh.cached, 0);
      assert.deepEqual(
        at(a.pixels, fresh.pixels, (x, y) => x.equals(y)),
        pixels,
        'cold revision pixel changes',
      );
      assert.deepEqual(
        at(b.pixels, fresh.pixels, (x, y) => x.equals(y)),
        [],
        'hot and cold RGBA',
      );
      assert.deepEqual(at(a.renderKeys, b.renderKeys), keys, 'render frame keys');
      assert.deepEqual(at(a.bakeKeys, b.bakeKeys), keys, 'preview frame keys');
      assert.deepEqual(at(a.seconds, b.seconds), [...new Set(keys.map((n) => Math.floor(n / 30)))], 'preview segment keys');
      assert.equal(b.cached, 90 - keys.length);
      if (undo) {
        // The moving marker gives each of these 90 frames its own pixels.
        assert.equal(new Set(a.pixels.map((p) => p.subarray(0, 96 * 8 * 4).toString('hex'))).size, 90);
        const restored = await render(hot, before);
        assert.equal(restored.cached, 90);
        assert.deepEqual(restored.renderKeys, a.renderKeys);
        assert.deepEqual(restored.bakeKeys, a.bakeKeys);
        assert.deepEqual(restored.seconds, a.seconds);
        assert.deepEqual(
          at(restored.pixels, a.pixels, (x, y) => x.equals(y)),
          [],
        );
      }
    } finally {
      await hot.renderer.close();
      await cold.renderer.close();
    }
  });
}
const revision = (l: Layer): Revision => ({ film: film([l]) });
const marker: Layer = {
  id: 'clock',
  type: 'shape',
  props: { x: 3, y: 4, w: 2, h: 2, fill: '#317376' },
  anim: [{ prop: 'x', from: 3, to: 92, ease: 'linear', dur: 89 / 30 }],
};
compare(
  'one X edit repaints frame 45 and second 1, undo reuses all 90 frames',
  { film: film([marker, box()]) },
  { film: film([marker, box({ anim: pulse('x', 32, 52) })]) },
  [45],
  [45],
  true,
);
compare(
  'moving and trimming a static layer preserves its overlap',
  revision(box({ start: '25f', end: '65f' })),
  revision(box({ start: '28f', end: '67f' })),
  [25, 26, 27, 65, 66],
);
const curve = (ease: string): Layer =>
  box({
    anim: [
      { prop: 'y', at: '36f', from: 12, to: 42, ease, dur: 10 / 30 },
      { prop: 'scale', at: '36f', from: 0.5, to: 2, ease, dur: 10 / 30 },
      { prop: 'y', at: '60f', from: 42, to: 20, ease: 'linear', dur: 0.25 },
    ],
  });
compare('a curve edit preserves both endpoints and the later Y track', revision(curve('linear')), revision(curve('inQuad')), range(37, 46));
const code = (color: string): Layer => ({
  id: 'code',
  type: 'code',
  start: '42f',
  end: '49f',
  props: { x: 32, y: 32, w: 20, h: 18, html: '<body style="background:' + color + '"></body>' },
});
compare('replacing a Code page repaints its visible window', revision(code('red')), revision(code('blue')), range(42, 49));
const nested = (peak: number): Revision => ({
  film: film([{ id: 'nested', type: 'composition', props: { composition: 'source', x: 48, y: 32, rate: 0.5 } }]),
  child: film([box({ anim: pulse('x', 32, peak, 21) })]),
});
compare('a retimed nested layer shows the edited child frame twice', nested(32), nested(50), [42, 43]);
const over = box({ id: 'over', start: '44f', end: '47f', props: { x: 32, y: 32, w: 10, h: 10, fill: '#00ffbb' } });
compare('only overlapping frames change when elements swap stacking order', { film: film([box(), over]) }, { film: film([over, box()]) }, [44, 45, 46]);
const blurred = (peak: number, camera = false): Revision => ({
  film: {
    ...film([box({ motionBlur: camera ? undefined : 180, anim: pulse('x', 32, peak) })]),
    ...(camera ? { camera: { props: { lens: 1200, motionBlur: 180 } } } : {}),
  },
});
compare('a half-frame layer shutter also invalidates the next frame', blurred(32), blurred(52), [45, 46]);
compare('a camera shutter retains the source track across all its samples', blurred(32, true), blurred(52, true), [45, 46], range(0, 90));

// Trimming an element's left edge, as the Studio does (core.ts nestedTime: `in` moves by as much, at its rate), keeps
// every frame that still shows the same source frame: only the frames it uncovers change.
const counting = { ...marker, id: 'count' };
const trimmedNested = (from: number): Revision => ({
  film: film([{ id: 'nested', type: 'composition', start: from + 'f', end: '60f', props: { composition: 'source', x: 48, y: 32, in: 1 + from / 30 } }]),
  child: film([counting]),
});
compare("trimming a nested composition's left edge repaints only the frames it uncovers", trimmedNested(0), trimmedNested(10), range(0, 10));
let clip = '';
const trimmedVideo = (from: number): Revision => {
  if (!clip) {
    clip = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'trim-clip-')), 'count.mp4');
    // Every source frame differs: a frame counter over a test pattern.
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=96x64:rate=30:duration=3',
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-g',
      '1',
      clip,
    ]);
  }
  return {
    film: film([
      { id: 'clip', type: 'video', start: from + 'f', end: '60f', props: { src: '/media/count.mp4', x: 48, y: 32, w: 96, h: 64, in: 0.5 + from / 30 } },
    ]),
    media: { 'count.mp4': clip },
  };
};
compare("trimming a video's left edge repaints only the frames it uncovers", trimmedVideo(0), trimmedVideo(10), range(0, 10));
