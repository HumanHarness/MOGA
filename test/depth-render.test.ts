// A depth space painted for real: what is nearer covers what is farther whatever the element order, an element of the
// composition passes between the elements of a group, distance shrinks, a camera without a lens
// keeps every size, and a project from before TSX keeps all of that once it is converted.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { convertProject } from '../ops/registry/convert-project.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
after(() => ctx.renderer.close());

const W = 640,
  H = 360;
const RED = '#e53935',
  BLUE = '#1e88e5',
  GREEN = '#43a047',
  GROUND = '#20242c';
const png = (f: string) => PNG.sync.read(fs.readFileSync(f));
const pixel = (p: PNG, x: number, y: number) => {
  const i = (y * p.width + x) * 4;
  return '#' + [0, 1, 2].map((k) => p.data[i + k].toString(16).padStart(2, '0')).join('');
};
const near = (a: string, b: string) => [1, 3, 5].every((k) => Math.abs(parseInt(a.slice(k, k + 2), 16) - parseInt(b.slice(k, k + 2), 16)) < 24);
/** Pictures of a composition at these seconds. */
const stills = async (composition: string, ts: number[], c = ctx) =>
  ((await registry.run('still', { composition, t: ts }, c)) as { file: string }[]).map((s) => png(path.join(c.project.dir, s.file)));
/** Pictures of a film with these elements at these seconds. */
const drawn = (name: string, duration: number, inside: string, ts: number[]) => {
  fs.writeFileSync(
    path.join(ctx.project.dir, 'compositions', `${name}.tsx`),
    `export default (
  <Composition id="${name}" width={${W}} height={${H}} fps={10} duration={${duration}} background="${GROUND}">
    ${inside}
  </Composition>
);
`,
  );
  return stills(name, ts);
};
const along = (p: PNG, colour: string) => Array.from({ length: p.width }, (_, x) => x).filter((x) => near(pixel(p, x, H / 2), colour));
/** How wide a colour runs along the middle row. */
const span = (p: PNG, colour: string) => {
  const xs = along(p, colour);
  return xs.length ? xs[xs.length - 1]! - xs[0]! + 1 : 0;
};

// blue is listed first (under everything in element order) and flies from far behind to the front, passing red and
// green, which stand at z −200 and −1200
const camera = (lens: number) => `<Camera id="camera" x={320} y={180}${lens ? ` lens={${lens}}` : ''} />`;
const flying = `<Rect id="blue" x={320} y={180} z={[{ at: 0, value: -3000 }, { at: 4, value: 200 }]} w={120} h={120} fill="${BLUE}" />`;
const cards = `<Rect id="green" x={380} y={180} z={-1200} w={160} h={160} fill="${GREEN}" />
    <Rect id="red" x={260} y={180} z={-200} w={160} h={160} fill="${RED}" />`;

/** At 0 s blue is far behind both; at 2.6 s it is between green and red; at 3.9 s in front of both. */
const passes = ([behind, between, front]: PNG[]) => {
  assert.ok(near(pixel(behind!, 320, 180), RED), 'far behind: red covers it');
  assert.ok(near(pixel(between!, 320, 180), RED), 'between: still behind red');
  assert.ok(near(pixel(between!, 346, 180), BLUE), 'between: in front of green');
  assert.ok(near(pixel(front!, 320, 180), BLUE), 'in front of both');
  // farther is smaller: red (z −200) is drawn at 1200 / 1400 of its size
  assert.ok(Math.abs(span(behind!, RED) - (160 * 1200) / 1400) <= 3, `red spans ${span(behind!, RED)}px`);
};
const TIMES = [0, 2.6, 3.9];

test('nearer covers farther whatever the order, and an outer element passes between those of a group', { timeout: 180000 }, async () => {
  passes(await drawn('deep', 4, [camera(1200), flying, cards].join('\n    '), TIMES));
  passes(await drawn('grouped', 4, [camera(1200), flying, `<Group id="shot">${cards}</Group>`].join('\n    '), TIMES));
});

test('a project from before TSX keeps its depth: an inline shared composition and a named one', { timeout: 180000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-test-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'Depth' }));
  const meta = (background: string) => ({ width: W, height: H, fps: 10, duration: 4, background });
  const shape = (id: string, fill: string, props: object) => ({ id, type: 'shape', props: { y: 180, w: 160, h: 160, fill, ...props } });
  const elements = [shape('green', GREEN, { x: 380, z: -1200 }), shape('red', RED, { x: 260, z: -200 })];
  const blue = {
    ...shape('blue', BLUE, { x: 320, z: -3000, w: 120, h: 120 }),
    anim: [{ prop: 'z', at: 0, dur: 4, from: -3000, to: 200, ease: { bezier: [0, 0, 1, 1], dur: 4 } }],
  };
  const film = (shot: object) => ({
    version: 2,
    meta: meta(GROUND),
    camera: { props: { lens: 1200, aperture: 0 } },
    elements: [blue, { id: 'shot', type: 'composition', space: 'shared', ...shot }],
  });
  const files = {
    cards: { version: 2, meta: meta('#ffffff'), elements },
    inline: film({ elements }),
    named: film({ props: { composition: 'cards', x: W / 2, y: H / 2 } }),
  };
  for (const [name, doc] of Object.entries(files)) fs.writeFileSync(path.join(dir, 'compositions', `${name}.json`), JSON.stringify(doc));
  const old = createContext(dir);
  after(() => old.renderer.close());
  await convertProject({ project: old.project }, {});
  passes(await stills('inline', TIMES, old));
  const named = await stills('named', TIMES, old);
  passes(named);
  // the ground of the composition it names is not drawn
  assert.ok(near(pixel(named[1]!, 600, 40), GROUND), `the ground at the edge is ${pixel(named[1]!, 600, 40)}`);
});

test('a camera without a lens keeps every size', { timeout: 180000 }, async () => {
  const [p] = await drawn('flat', 4, [camera(0), cards].join('\n    '), [0]);
  assert.ok(Math.abs(span(p!, RED) - 160) <= 2, `red spans ${span(p!, RED)}px`);
});

test('a card turned in depth keeps its parts on it: the dot stays in front of its own background', { timeout: 180000 }, async () => {
  const inside = `${camera(800)}
    <Null id="card" x={320} y={180} rotateY={-60} />
    <Rect id="bg" parent="card" threeD x={0} y={0} w={400} h={200} fill="${BLUE}" />
    <Rect id="dot" parent="card" threeD x={100} y={0} w={40} h={40} fill="${RED}" />`;
  const [p] = await drawn('deck', 1, inside, [0.5]);
  // turned −60° about its middle, the right half comes nearer: the dot is at 320 + 100·cos 60° = 370, seen a little
  // right of that, foreshortened with its card and drawn over the background
  const reds = along(p!, RED);
  assert.ok(reds.length > 0, 'the dot shows');
  const mid = (reds[0]! + reds[reds.length - 1]!) / 2;
  assert.ok(mid > 360 && mid < 400, `the dot sits where its place on the turned card is (centre ${mid})`);
  assert.ok(reds.length < 40, `the dot turns with the card (${reds.length} px wide)`);
});

test('a line in depth passes behind one card and in front of another', { timeout: 180000 }, async () => {
  // one line across the frame, far back on the left and near on the right; a card on each side sits between
  const inside = `${camera(800)}
    <Rect id="left" x={180} y={180} w={160} h={160} fill="${BLUE}" />
    <Rect id="right" x={460} y={180} w={160} h={160} fill="${GREEN}" />
    <Path id="line" x={320} y={180} points={[[-300, 0, -200], [0, 0, 0], [300, 0, 200]]} stroke="${RED}" strokeWidth={16} />`;
  const [p] = await drawn('line', 1, inside, [0.5]);
  assert.ok(near(pixel(p!, 320, H / 2), RED), 'the line shows between the cards');
  assert.ok(near(pixel(p!, 180, H / 2), BLUE), 'the left card covers the line behind it');
  assert.ok(near(pixel(p!, 460, H / 2), RED), 'the line passes in front of the right card');
  assert.ok(near(pixel(p!, 460, H / 2 - 40), GREEN), 'the right card shows above the line');
});

test('an element on the frame (fixed) is drawn over the depth space', { timeout: 180000 }, async () => {
  const inside = `${camera(800)}
    <Rect id="badge" fixed={true} x={320} y={180} w={60} h={60} fill="${RED}" />
    <Rect id="card" x={320} y={180} z={200} w={300} h={200} fill="${BLUE}" />`;
  const [p] = await drawn('over', 1, inside, [0.5]);
  assert.ok(near(pixel(p!, 320, 180), RED), 'the element on the frame shows over a near card');
});
