// A depth space painted for real (needs Chromium; local `pnpm check`): what is nearer covers what is farther whatever
// the element order, an element of the outer composition passes between the elements of a shared group, distance
// shrinks, and a camera without a lens paints as it always did.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());

const W = 640,
  H = 360;
const RED = '#e53935',
  BLUE = '#1e88e5',
  GREEN = '#43a047';
// blue is listed first (under everything in element order) and flies from far behind to the front, passing red and
// green, which a shared group holds at z −200 and −1200
const doc = (lens: number) => ({
  version: 2,
  meta: { title: 'depth', width: W, height: H, fps: 10, duration: 4, background: '#20242c' },
  camera: { props: { lens, aperture: 0 } },
  elements: [
    {
      id: 'blue',
      type: 'shape',
      props: { x: 320, y: 180, w: 120, h: 120, z: -3000, fill: BLUE },
      anim: [{ prop: 'z', at: 0, dur: 4, from: -3000, to: 200, ease: { bezier: [0, 0, 1, 1], dur: 4 } }],
      allow: { overlap: 'it flies through the cards' },
    },
    {
      id: 'shot',
      type: 'composition',
      space: 'shared',
      elements: [
        { id: 'green', type: 'shape', props: { x: 380, y: 180, w: 160, h: 160, z: -1200, fill: GREEN }, allow: { overlap: 'layered in depth' } },
        { id: 'red', type: 'shape', props: { x: 260, y: 180, w: 160, h: 160, z: -200, fill: RED }, allow: { overlap: 'layered in depth' } },
      ],
    },
  ],
});
const png = (f: string) => PNG.sync.read(fs.readFileSync(path.join(ctx.project.dir, f)));
const pixel = (p: PNG, x: number, y: number) => {
  const i = (y * p.width + x) * 4;
  return '#' + [0, 1, 2].map((k) => p.data[i + k].toString(16).padStart(2, '0')).join('');
};
const near = (a: string, b: string) => [1, 3, 5].every((k) => Math.abs(parseInt(a.slice(k, k + 2), 16) - parseInt(b.slice(k, k + 2), 16)) < 24);
const stills = async (composition: string, ts: number[]) => ((await run('still', { composition, t: ts })) as { file: string }[]).map((s) => png(s.file));
// how wide a colour runs along the middle row
const span = (p: PNG, colour: string) => {
  const xs = Array.from({ length: p.width }, (_, x) => x).filter((x) => near(pixel(p, x, H / 2), colour));
  return xs.length ? xs[xs.length - 1] - xs[0] + 1 : 0;
};

test("nearer covers farther whatever the order, and an outer element passes between a shared group's", { timeout: 180000 }, async () => {
  await run('put_composition', { name: 'deep', composition: doc(1200) });
  // t 0: blue far behind both; t 2.6: at z −920, between green (−1200) and red (−200); t 3.9: in front of both
  const [behind, between, front] = await stills('deep', [0, 2.6, 3.9]);
  assert.ok(near(pixel(behind, 320, 180), RED), 'far behind: red covers it');
  assert.ok(near(pixel(between, 320, 180), RED), 'between: still behind red');
  assert.ok(near(pixel(between, 346, 180), BLUE), 'between: in front of green');
  assert.ok(near(pixel(front, 320, 180), BLUE), 'in front of both');
  // farther is smaller: red (z −200) is drawn at 1200 / 1400 of its size
  assert.ok(Math.abs(span(behind, RED) - (160 * 1200) / 1400) <= 3, `red spans ${span(behind, RED)}px`);
});

test('a camera without a lens paints as before: element order, z only stacks', { timeout: 180000 }, async () => {
  await run('put_composition', { name: 'flat', composition: doc(0) });
  const [a] = await stills('flat', [0]);
  // flat: no perspective (red is life size) and z still stacks, higher on top
  assert.ok(Math.abs(span(a, RED) - 160) <= 2, `red spans ${span(a, RED)}px`);
});

test('a composition element marked shared paints like the inline one: its elements join the outer space', { timeout: 180000 }, async () => {
  const inline = doc(1200);
  const shot = inline.elements[1]!;
  await run('put_composition', {
    name: 'cards',
    composition: { version: 2, meta: { width: W, height: H, fps: 10, duration: 4, background: '#ffffff' }, elements: shot.elements },
  });
  await run('put_composition', {
    name: 'deep-ref',
    composition: {
      ...inline,
      elements: [inline.elements[0], { id: 'shot', type: 'composition', space: 'shared', props: { composition: 'cards', x: W / 2, y: H / 2 } }],
    },
  });
  const [between] = await stills('deep-ref', [2.6]);
  assert.ok(near(pixel(between, 320, 180), RED), 'between: behind red');
  assert.ok(near(pixel(between, 346, 180), BLUE), 'between: in front of green');
  // the named composition's white ground is not drawn: its frame is gone
  assert.ok(near(pixel(between, 600, 40), '#20242c'), `the ground at the edge is ${pixel(between, 600, 40)}`);
});

test('a card turned in depth keeps its parts on it: the dot stays in front of its own background', { timeout: 180000 }, async () => {
  // without the card, the dot (100 px right of the background's centre) would swing back behind the turned
  // background's centre depth and be drawn under it
  const deck = (card: boolean) => ({
    version: 2,
    meta: { title: 'deck', width: W, height: H, fps: 10, duration: 1, background: '#20242c' },
    camera: { props: { lens: 800, aperture: 0 } },
    elements: [
      { id: 'bg', type: 'shape', props: { x: 320, y: 180, w: 400, h: 200, fill: BLUE }, anim: [{ prop: 'tiltY', from: 0, to: -60, at: 0, dur: 0.2 }] },
      { id: 'dot', type: 'shape', props: { x: 420, y: 180, w: 40, h: 40, fill: RED }, ...(card ? { card: 'bg' } : {}), allow: { overlap: 'on its card' } },
    ],
  });
  await run('put_composition', { name: 'deck', composition: deck(true) });
  const [p] = await stills('deck', [0.5]);
  // the card turned −60° about its middle: its right half comes nearer, so the dot is now at 320 + 100·cos 60° = 370,
  // seen a little right of that, and drawn over the background
  const reds = Array.from({ length: W }, (_, x) => x).filter((x) => near(pixel(p, x, H / 2), RED));
  assert.ok(reds.length > 0, 'the dot shows');
  const mid = (reds[0] + reds[reds.length - 1]) / 2;
  assert.ok(mid > 360 && mid < 400, `the dot sits where its place on the turned card is (centre ${mid})`);
  // the dot is drawn at its card's depth: tilted with it, so it is foreshortened too
  assert.ok(reds.length < 40, `the dot turns with the card (${reds.length} px wide)`);
});

test('a line in depth passes behind one card and in front of another', { timeout: 180000 }, async () => {
  // one line across the frame, far back on the left and near on the right; a card on each side sits between
  const deck = {
    version: 2,
    meta: { title: 'line', width: W, height: H, fps: 10, duration: 1, background: '#20242c' },
    camera: { props: { lens: 800, aperture: 0 } },
    elements: [
      { id: 'left', type: 'shape', props: { x: 180, y: 180, w: 160, h: 160, fill: BLUE } },
      { id: 'right', type: 'shape', props: { x: 460, y: 180, w: 160, h: 160, fill: GREEN } },
      {
        id: 'line',
        type: 'shape',
        props: {
          x: 320,
          y: 180,
          z: 0,
          points: [
            [-300, 0, -200],
            [0, 0, 0],
            [300, 0, 200],
          ],
          stroke: RED,
          strokeWidth: 16,
        },
        allow: { overlap: 'it passes behind one card and in front of the other' },
      },
    ],
  };
  await run('put_composition', { name: 'line', composition: deck });
  const [p] = await stills('line', [0.5]);
  // in the gap between the cards the line shows; over the left card it is behind it, over the right one in front
  assert.ok(near(pixel(p, 320, H / 2), RED), 'the line shows between the cards');
  assert.ok(near(pixel(p, 180, H / 2), BLUE), 'the left card covers the line behind it');
  assert.ok(near(pixel(p, 460, H / 2), RED), 'the line passes in front of the right card');
  assert.ok(near(pixel(p, 460, H / 2 - 40), GREEN), 'the right card shows above the line');
});

test('an element on the frame (fixed) is drawn over the depth space', { timeout: 180000 }, async () => {
  const deck = {
    version: 2,
    meta: { title: 'over', width: W, height: H, fps: 10, duration: 1, background: '#20242c' },
    camera: { props: { lens: 800, aperture: 0 } },
    elements: [
      { id: 'badge', type: 'shape', fixed: true, props: { x: 320, y: 180, w: 60, h: 60, fill: RED }, allow: { overlap: 'it floats over the card' } },
      { id: 'card', type: 'shape', props: { x: 320, y: 180, z: 200, w: 300, h: 200, fill: BLUE } },
    ],
  };
  await run('put_composition', { name: 'over', composition: deck });
  const [p] = await stills('over', [0.5]);
  assert.ok(near(pixel(p, 320, 180), RED), 'the element on the frame shows over a near card');
});
