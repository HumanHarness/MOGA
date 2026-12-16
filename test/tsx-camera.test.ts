// add_camera, add_null and set_parent on a TSX composition (ops/registry/tsx-camera.ts, issue 1637).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';

const film = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={8}>
    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />
    <Rect id="card" w={200} h={100} x={300} y={200} z={-100} fill="#f5a524" />
  </Composition>
);
`;

function project() {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
  const ctx = createContext(dir);
  const run = (op: string, i: Record<string, unknown>): Promise<any> => registry.run(op, i, ctx);
  const text = () => fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8');
  return { run, text };
}

/** Where each drawn element's box is at t. */
async function boxes(run: (op: string, i: Record<string, unknown>) => Promise<any>, t = 1) {
  const r = await run('timeline', { composition: 'film', t });
  return Object.fromEntries(r.elements.map((e: any) => [e.element, e.box]));
}

test('add_camera frames the composition as it is drawn, so nothing moves until the camera does', async () => {
  const { run, text } = project();
  const flat = await boxes(run);
  const r = await run('add_camera', { composition: 'film' });
  assert.equal(r.element, 'camera');
  assert.match(text(), /<Camera id="camera" lens="50mm" x=\{640\} y=\{360\} \/>/);
  // the card at z -100 is now seen in depth: farther, so smaller, about the frame's centre; the ground at 0 is life size
  const seen = await boxes(run);
  assert.deepEqual(seen.ground, flat.ground);
  assert.ok(seen.card.w < flat.card.w);
  // a second one goes on top, for its own time
  const r2 = await run('add_camera', { composition: 'film', lens: 85, at: 4 });
  assert.equal(r2.element, 'camera-2');
  assert.match(text(), /<Camera id="camera-2" lens="85mm" start=\{4\} x=\{640\} y=\{360\} \/>/);
  await assert.rejects(run('add_camera', { composition: 'film', id: 'card' }), /already an element "card"/);
  await assert.rejects(run('add_camera', { composition: 'film', at: 9 }), /past the end/);
  await run('undo', {});
  await run('undo', {});
  assert.equal(text(), film);
});

test('set_parent keeps a layer where it is, as After Effects parenting does, and refuses a loop', async () => {
  const { run, text } = project();
  await run('add_camera', { composition: 'film' });
  const n = await run('add_null', { composition: 'film', id: 'rig', x: 640, y: 360 });
  assert.equal(n.element, 'rig');
  await run('set_props', { composition: 'film', element: 'rig', props: { rotate: 90, scale: 2 } });
  const before = await boxes(run);
  const r = await run('set_parent', { composition: 'film', element: 'card', parent: 'rig' });
  assert.deepEqual(r.kept.sort(), ['rotate', 'scale', 'x', 'y', 'z']);
  const after = await boxes(run);
  for (const k of ['x', 'y', 'w', 'h'] as const) assert.ok(Math.abs(after.card[k] - before.card[k]) < 0.5, `${k}: ${after.card[k]} ${before.card[k]}`);
  // card in rig's space: (300 - 640, 200 - 360) turned back 90° and halved
  assert.match(text(), /<Rect id="card" fill="#f5a524" h=\{100\} parent="rig" rotate=\{-90\} scale=\{0.5\} w=\{200\} x=\{-80\} y=\{170\} z=\{-50\} \/>/);
  // the camera can follow the null too, and a loop through it is refused with its chain
  await run('set_parent', { composition: 'film', element: 'camera', parent: 'card' });
  await assert.rejects(run('set_parent', { composition: 'film', element: 'rig', parent: 'camera' }), /rig → camera → card → rig would go round/);
  // unlinked, it comes back to where it was written
  await run('set_parent', { composition: 'film', element: 'camera', parent: null });
  await run('set_parent', { composition: 'film', element: 'card', parent: null });
  assert.match(text(), /<Rect id="card" fill="#f5a524" h=\{100\} w=\{200\} x=\{300\} y=\{200\} z=\{-100\} \/>/);
  // a parent that moves has no one place to keep the layer in
  await run('set_props', {
    composition: 'film',
    element: 'rig',
    props: {
      x: [
        { at: 0, value: 0 },
        { at: 2, value: 100 },
      ],
    },
  });
  await assert.rejects(run('set_parent', { composition: 'film', element: 'card', parent: 'rig' }), /"rig" moves .* give keep false/);
  await run('set_parent', { composition: 'film', element: 'card', parent: 'rig', keep: false });
  assert.match(text(), /<Rect id="card" fill="#f5a524" h=\{100\} parent="rig" w=\{200\} x=\{300\} y=\{200\} z=\{-100\} \/>/);
});
