// An orbit about the point of the scene under the cursor (#1768; studio/features/camera-tool.tsx, preview-stage.ts
// pointAt). On a copy of Kiko's `depth` (the orbit camera at 0.5 s, on a turning null), the engine's hit for a frame
// point says where the thing drawn there stands in the space of the camera filming (engine/format/src/boxes.rs `hit`,
// core/pick-under.ts `pointUnder`), as the preview's stage asks it once per press. move_camera, the operation the camera
// tool writes and an agent calls, orbits about that point: the point of the card (turned in depth, nearer than life
// size) stays under the same frame point, where an orbit about the camera's own point (move_camera's default, on the
// plane drawn at life size) carries it away. Over nothing in the camera's space (the empty corner) there is no point,
// and the tool falls back to that default; the caption fixed on the frame is passed for what the camera sees behind it.
// camera_rig reads back the pose move_camera answered. Needs moga-gpu built (cd engine && cargo build --release --bin moga-gpu, or MOGA_GPU).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pointUnder, type Point3 } from '../core/pick-under.ts';
import { createContext } from '../ops/context.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { registry } from '../ops/registry.ts';
import { REPO } from './helpers.ts';
import { serveEngine } from './engine-ask.ts';

const skip = !fs.existsSync(engineBinary()) && 'moga-gpu is not built';
const AT = 0.5;
/** The frame point pressed: on the card, in front of Kiko. */
const PRESS: [number, number] = [840, 256];

const distance = (a: Point3, b: Point3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function kiko() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-under-cursor-'));
  fs.cpSync(path.join(REPO, 'engine/fixture/projects/kiko'), dir, { recursive: true });
  return { dir, ctx: createContext(dir) };
}

test('an orbit turns about the point under the press, which stays under it; over nothing, about the camera’s own', { skip }, async () => {
  const { dir, ctx } = kiko();
  const engine = serveEngine(dir);
  after(() => engine.close());
  const rel = 'compositions/depth.tsx';
  await engine.load(rel);

  // the press: the stage's hit, as preview-stage.ts pointAt asks it
  const under = await engine.hit(AT, PRESS);
  assert.equal(under[0]?.ids[0], 'card', JSON.stringify(under));
  const about = pointUnder(under);
  assert.ok(about, 'the card stands in the camera space: ' + JSON.stringify(under));
  // on its turned plane, nearer than its centre's depth (85) on this side; Kiko behind it at life size (z 0)
  assert.ok(about[2] > 85 && about[2] < 120, JSON.stringify(under));
  assert.ok(
    under.slice(1).some((u) => u.ids.includes('kiko') && u.point && Math.abs(u.point[2]) < 1e-6),
    JSON.stringify(under),
  );

  // camera_rig: the pose the tool reads once per drag, in the camera's container (the composition, through the null)
  const rig = (await registry.run('camera_rig', { composition: 'depth', at: AT }, ctx)) as { camera: string; pose: { eye: Point3 } };
  assert.equal(rig.camera, 'orbit');

  // what the camera tool writes on letting go (camera-tool.tsx moveOf), and what an agent calls
  const move = { composition: 'depth', camera: rig.camera, at: AT, orbit: { x: -18, y: 6 } };
  const before = fs.readFileSync(path.join(dir, rel), 'utf8');
  const answer = (await registry.run('move_camera', { ...move, about }, ctx)) as { eye: Point3; rotateY: number; rotateX: number };
  const read = (await registry.run('camera_rig', { composition: 'depth', at: AT }, ctx)) as { pose: { eye: Point3; rotateY: number; rotateX: number } };
  // read back as written
  assert.ok(distance(read.pose.eye, answer.eye) < 1e-3, JSON.stringify({ read: read.pose, answer }));
  assert.ok(Math.abs(read.pose.rotateY - answer.rotateY) < 1e-3 && Math.abs(read.pose.rotateX - answer.rotateX) < 1e-3);
  // it went round the point, as far from it as it was
  assert.ok(distance(read.pose.eye, rig.pose.eye) > 100, 'the camera moved');
  assert.ok(Math.abs(distance(read.pose.eye, about) - distance(rig.pose.eye, about)) < 1e-3);

  // drawn again: the same point of Kiko is under the press
  await engine.load(rel);
  const still = pointUnder(await engine.hit(AT, PRESS));
  assert.ok(still && distance(still, about) < 0.5, JSON.stringify({ about, still }));

  // the same drag about the camera's own point (move_camera's default, on the plane drawn at life size, 1200 px ahead)
  // carries what was under the press away
  fs.writeFileSync(path.join(dir, rel), before);
  await registry.run('move_camera', move, ctx);
  await engine.load(rel);
  const away = pointUnder(await engine.hit(AT, PRESS));
  assert.ok(!away || distance(away, about) > 20, JSON.stringify({ about, away }));
  if (process.env.ORBIT_TRACE) console.log(JSON.stringify({ about, still, away, eye: [rig.pose.eye, read.pose.eye] }));

  // over nothing in the camera's space there is no point (the corner, left of Kiko's shader box)
  fs.writeFileSync(path.join(dir, rel), before);
  await engine.load(rel);
  assert.equal(pointUnder(await engine.hit(AT, [6, 6])), null);
  // the caption fixed on the frame is nowhere in that space: the point is of what the camera sees behind it
  const caption = await engine.hit(AT, [144, 467]);
  assert.equal(caption[0]?.ids[0], 'caption', JSON.stringify(caption));
  assert.equal(caption[0]?.point, undefined);
  assert.deepEqual(pointUnder(caption), caption.find((u) => u.point)?.point ?? null);
});
