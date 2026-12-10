// Adjustment elements painted for real (needs Chromium and ffmpeg; local `pnpm check`): the shader grades what is under
// it exactly as the TypeScript twin says, what is over it stays as it was, and a render lands each change of grade on
// its own frame.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PNG } from 'pngjs';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { gradeOf, gradePixel, parseCube } from '../core/grade.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());

// flat colours only: an edge is antialiased the same way under the grade and in the twin's input
const COLOURS = ['#1e88e5', '#e53935', '#43a047', '#fdd835', '#8e24aa', '#ffffff'];
const doc = () => ({
  version: 2,
  meta: { title: 'grade', width: 640, height: 360, fps: 30, background: '#20242c' },
  elements: [
    ...COLOURS.map((fill, i) => ({
      id: `c${i}`,
      type: 'shape',
      end: 2,
      props: { x: 60 + i * 104, y: 140, w: 96, h: 200, fill },
      allow: { crowded: 'a row of swatches' },
    })),
    { id: 'over', type: 'shape', end: 2, props: { x: 320, y: 320, w: 600, h: 40, fill: '#ff6d00' } },
  ],
});
const LUT = path.join(ctx.project.dir, 'warm.cube');
// a small warm look: red up, blue down
fs.writeFileSync(
  LUT,
  [
    'LUT_3D_SIZE 3',
    ...Array.from({ length: 27 }, (_, k) => [k % 3, Math.floor(k / 3) % 3, Math.floor(k / 9)].map((v) => v / 2)).map(
      ([r, g, b]) => `${Math.min(1, r * 1.1)} ${g} ${b * 0.85}`,
    ),
  ].join('\n'),
);
const png = (f: string) => PNG.sync.read(fs.readFileSync(path.join(ctx.project.dir, f)));
const still = async (composition: string, t: number) => png((await run('still', { composition, t: [t] }))[0].file);

test('the shader grades what is under the element as the twin does, and leaves what is over it alone', { timeout: 180000 }, async () => {
  await run('put_composition', { name: 'plain', composition: doc() });
  await run('put_composition', { name: 'graded', composition: doc() });
  const props = {
    exposure: 0.4,
    contrast: 0.3,
    saturation: 1.3,
    temperature: 0.3,
    tint: -0.2,
    curve: [
      [0, 0.04],
      [0.5, 0.52],
      [1, 0.97],
    ],
    lutMix: 0.8,
  };
  // under the bar ("over"), on top of the swatches
  await run('add_adjustment', { composition: 'graded', at: COLOURS.length, lut: LUT, ...props });
  const a = await still('plain', 1),
    b = await still('graded', 1);
  const cube = parseCube(fs.readFileSync(LUT, 'utf8'));
  const g = gradeOf(props);
  let worst = 0,
    at = '';
  for (let y = 0; y < a.height; y++)
    for (let x = 0; x < a.width; x++) {
      const i = (y * a.width + x) * 4;
      const src = [a.data[i], a.data[i + 1], a.data[i + 2]].map((v) => v / 255) as [number, number, number];
      // the bar is over the element: as it was
      const want = y >= 300 && y < 340 && x >= 20 && x < 620 ? src : gradePixel(src, g, 1, cube);
      for (let k = 0; k < 3; k++) {
        const d = Math.abs(Math.round(want[k] * 255) - b.data[i + k]);
        if (d > worst)
          [worst, at] = [
            d,
            `${x},${y}: ${[...src].map((v) => Math.round(v * 255))} → ${[b.data[i], b.data[i + 1], b.data[i + 2]]}, want ${want.map((v) => Math.round(v * 255))}`,
          ];
      }
    }
  assert.ok(worst <= 2, `worst channel difference ${worst} (8-bit levels) at ${at}`);
  const lint = await run('lint', { composition: 'graded', render: false });
  assert.ok(!lint.issues.some((x: any) => x.rule.startsWith('adjustment/')));
});

test('an adjustment keeps the motion blur of the elements it grades', async () => {
  const moving = {
    id: 'bar',
    type: 'shape',
    end: 1,
    motionBlur: true,
    props: { x: 80, y: 90, w: 20, h: 40, fill: '#ffffff' },
    anim: [{ prop: 'x', from: 80, to: 240, at: 0, ease: { linear: 1 } }],
  };
  const composition = {
    version: 2,
    meta: { width: 320, height: 180, fps: 5, duration: 1, background: '#000000' },
    elements: [moving],
  };
  await run('put_composition', { name: 'shutter', composition });
  const plain = await still('shutter', 0.4);
  await run('put_composition', { name: 'graded-shutter', composition });
  await run('add_adjustment', { composition: 'graded-shutter', saturation: 0 });
  const graded = await still('graded-shutter', 0.4);
  // A grey edge on this white bar is the shutter's trail. Desaturating it preserves that edge.
  const row = (p: PNG) => Array.from({ length: p.width }, (_, x) => p.data[(90 * p.width + x) * 4]!);
  const ungraded = row(plain);
  const trail = ungraded.flatMap((v, x) => (v > 20 && v < 235 ? [x] : []));
  assert.ok(trail.length >= 8, 'the ungraded bar leaves a visible trail');
  const grey = row(graded);
  for (const x of trail) assert.ok(Math.abs(grey[x]! - ungraded[x]!) <= 3, `the grade preserves the trail at x=${x}`);
});

test('a render shows a change of grade on the frame it is keyed on', { timeout: 180000 }, async () => {
  await run('put_composition', { name: 'step', composition: doc() });
  await run('add_adjustment', { composition: 'step', exposure: -4 });
  await run('edit_elements', {
    composition: 'step',
    elements: [
      {
        element: 'grade',
        keyframes: {
          exposure: [
            { t: '14f', v: -4 },
            { t: '15f', v: 2, ease: 'linear' },
          ],
        },
      },
    ],
  });
  const r = await run('render', { composition: 'step' });
  const mean = (n: number) => {
    const raw = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      path.join(ctx.project.dir, r.file ?? 'out/step.mp4'),
      '-vf',
      `select=eq(n\\,${n})`,
      '-vframes',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      '-',
    ]);
    return raw.reduce((s, v) => s + v, 0) / raw.length;
  };
  const first = mean(0),
    before = mean(14),
    on = mean(15);
  // the first frame a renderer grabs is drawn too, not a blank canvas
  assert.ok(Math.abs(first - before) < 2, `frame 0 at ${first.toFixed(1)}, frame 14 at ${before.toFixed(1)}`);
  assert.ok(on > before + 40, `frame 14 at ${before.toFixed(1)}, frame 15 at ${on.toFixed(1)}`);
});

test('a code element under an adjustment element is an error: its page cannot be read back', async () => {
  await run('put_composition', { name: 'coded', composition: doc() });
  await run('add_code', { composition: 'coded', html: '<body style="background:red"></body>', w: 200, h: 100 });
  await run('add_adjustment', { composition: 'coded', saturation: 0 });
  const lint = await run('lint', { composition: 'coded', render: false });
  assert.ok(lint.issues.some((x: any) => x.rule === 'adjustment/code-beneath' && x.element === 'code'));
});
