// The preview's viewpoints (#1769; core/viewpoint.ts, studio/features/viewpoint.ts, camera-tool.tsx's viewpoint drags,
// engine/format/src/format/viewpoint.rs). Pure geometry first, then a seeded walk on a copy of Kiko's `depth` (the
// orbit camera on its turning null films 0–1 s, none 1–2 s, the detail camera 2–4 s) against the engine as the native
// stage asks it. Each step does one of what a person does in the preview: chooses a viewpoint (the camera, front,
// left, top or free, opened as the Studio opens it: from the camera filming at the playhead, framing every camera's
// path), moves it with a camera tool (orbit about the point under the press, pan, dolly), drags an arrow of an
// element in depth seen from it and writes what the Studio writes on letting go, or reads where the cameras stand.
// After each step it checks: the project's files changed only by an arrow's write, and then only the element's own
// x, y and z in the file (a viewpoint chosen or moved writes nothing, anywhere: it is the Studio's alone); the boxes
// the engine measures in a viewpoint are seen through it (the axis handles' geometry is the viewpoint's, so the point
// pressed lands under the pointer as the person sees it); and each camera's pose and frustum, as the overlay draws
// them, are what camera_rig { cuts: true } reads (an agent's and an MCP client's read), the frustum's corners landing on
// the frame's corners through the camera's own projection. At the end every write is undone and the file is the one
// the walk began with. Needs moga-gpu built (cd engine && cargo build --release --bin moga-gpu, or MOGA_GPU).
//
// Replay: VIEW_SEED=3 VIEW_STEPS=60 VIEW_TRACE=1 node scripts/tests.ts fast test/viewpoint-monkey.test.ts
//         VIEW_SEEDS=20 node scripts/tests.ts fast test/viewpoint-monkey.test.ts
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { axisDrag, grabAxis, handlesOf, movedPivot, along, seen, tidyShift, type Handle, type Pt } from '../core/axis-handles.ts';
import { RAD, type CameraPlan, type Vec } from '../core/parent-space.ts';
import { pointUnder } from '../core/pick-under.ts';
import {
  engineView,
  fitted,
  frustumOf,
  moveView,
  openingOf,
  pathFrames,
  project,
  projectLine,
  type CameraPose,
  type Seeing,
  type Viewpoint,
} from '../core/viewpoint.ts';
import { createContext } from '../ops/context.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { registry } from '../ops/registry.ts';
import { REPO } from './helpers.ts';
import { serveEngine } from './engine-ask.ts';

const near = (a: number, b: number, eps: number, what = '') => assert.ok(Math.abs(a - b) <= eps, `${what} ${a} is not ${b} (±${eps})`);
const nearAll = (a: readonly number[], b: readonly number[], eps: number, what = '') => a.forEach((v, i) => near(v, b[i]!, eps, `${what}[${i}]`));

/** Where a camera at `p` draws a point, as the engine's `Cam::project` does (its roll and zoom included). */
function filmed(p: CameraPose, w: number, h: number, q: Vec): Pt {
  const [r, d, f] = p.axes;
  const v = [q[0] - p.eye[0], q[1] - p.eye[1], q[2] - p.eye[2]] as Vec;
  const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const s = (p.lens / dot(v, f)) * p.zoom;
  const [dx, dy] = [dot(v, r) * s, dot(v, d) * s];
  const [sn, cs] = [Math.sin(-p.roll * RAD), Math.cos(-p.roll * RAD)];
  return [w / 2 + dx * cs - dy * sn, h / 2 + dx * sn + dy * cs];
}

test("a camera's frustum is what it films: its corners land on the frame's, rolled and zoomed too", () => {
  for (const roll of [0, 17, -90])
    for (const zoom of [1, 1.6]) {
      const yaw = 25 * RAD;
      const pose: CameraPose = {
        eye: [300, 200, 900],
        axes: [
          [Math.cos(yaw), 0, Math.sin(yaw)],
          [0, 1, 0],
          [Math.sin(yaw), 0, -Math.cos(yaw)],
        ],
        lens: 1000,
        zoom,
        roll,
      };
      const fr = frustumOf(pose, 1280, 720);
      const want: Pt[] = [
        [0, 0],
        [1280, 0],
        [1280, 720],
        [0, 720],
      ];
      fr.corners.forEach((c, i) => nearAll(filmed(pose, 1280, 720, c), want[i]!, 1e-6, `roll ${roll} zoom ${zoom} corner ${i}`));
    }
});

test('front, left and top look along −z, +x and +y; a free viewpoint orbits about the point given and keeps it in place', () => {
  const o = {
    width: 1080,
    height: 540,
    eye: [540, 270, 1200] as Vec,
    forward: [0, 0, -1] as Vec,
    lens: 1200,
  };
  const pts: Vec[] = [
    [0, 0, 0],
    [1080, 540, 0],
    [540, 270, 1200],
  ];
  const f = (v: Viewpoint) => engineView(v).axes[2].map((x) => Math.round(x * 1e9) / 1e9 + 0);
  assert.deepEqual(f(fitted('front', o, pts)), [0, 0, -1]);
  assert.deepEqual(f(fitted('left', o, pts)), [1, 0, 0]);
  assert.deepEqual(f(fitted('top', o, pts)), [0, 1, 0]);
  // a top view frames the camera's eye and the frame's plane: both on the frame
  const top = engineView(fitted('top', o, pts));
  for (const p of pts) {
    const at = project(top, 1080, 540, p)!;
    assert.ok(at[0] >= 0 && at[0] <= 1080 && at[1] >= 0 && at[1] <= 540, `${p} is in the top view at ${at}`);
  }
  // an orbit about a point keeps that point where it was drawn
  const free = fitted('free', o, pts);
  const about: Vec = [700, 300, -100];
  const before = project(engineView(free), 1080, 540, about)!;
  const turned = moveView(free, { orbit: { x: 20, y: -10 }, about });
  nearAll(project(engineView(turned), 1080, 540, about)!.slice(0, 2), before.slice(0, 2), 1e-6, 'the point orbited about');
  // a front view turned becomes the free one, the same size at its centre
  const front = fitted('front', o, pts);
  const freed = moveView(front, { orbit: { x: 5, y: 0 } });
  assert.equal(freed.name, 'free');
  near(freed.lens / freed.far, front.lens / front.far, 1e-9, 'scale kept');
  // a pan moves the scene under the pointer by as many frame pixels; a dolly in a front view zooms
  const panned = moveView(front, { pan: { x: 40, y: 0 } });
  near(project(engineView(panned), 1080, 540, front.centre)![0], project(engineView(front), 1080, 540, front.centre)![0] - 40, 1e-6, 'pan');
  near(moveView(front, { dolly: 1 }).lens, front.lens * 2, 1e-9, 'zoom');
});

test('a path behind the viewpoint is cut where it crosses, and sampled at most 240 times', () => {
  const v = {
    eye: [0, 0, 0] as Vec,
    axes: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, -1],
    ] as [Vec, Vec, Vec],
    lens: 100,
  };
  const runs = projectLine(v, 200, 100, [
    [0, 0, -100],
    [0, 0, 100],
    [10, 0, -50],
  ]);
  assert.equal(runs.length, 2, 'two runs, broken behind the eye');
  assert.deepEqual(pathFrames(10), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const long = pathFrames(1000);
  assert.ok(long.length <= 241 && long[0] === 0 && long[long.length - 1] === 999);
});

const skip = !fs.existsSync(engineBinary()) && 'moga-gpu is not built';
const SEEDS = process.env.VIEW_SEED ? [Number(process.env.VIEW_SEED)] : Array.from({ length: Number(process.env.VIEW_SEEDS ?? 3) }, (_, i) => i + 1);
const STEPS = Number(process.env.VIEW_STEPS ?? 24);
const TRACE = !!process.env.VIEW_TRACE;
const TIMES = [0, 0.5, 1.5, 2, 3];
const SEEINGS: Seeing[] = ['camera', 'front', 'left', 'top', 'free'];
const IDS = ['card', 'sun', 'halo'];

/** mulberry32: the same choices for the same seed. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Every file of the project and its bytes' hash. */
function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.set(path.relative(dir, p).replaceAll(path.sep, '/'), crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex'));
    }
  };
  walk(dir);
  return out;
}
const changed = (a: Map<string, string>, b: Map<string, string>) => [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k)).sort();

for (const seed of SEEDS)
  test(
    `viewpoints seed ${seed}: chosen and moved they write nothing; arrows dragged in them are read through them; frustums are camera_rig's`,
    { skip },
    async () => {
      const rnd = random(seed);
      const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!;
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viewpoint-'));
      fs.cpSync(path.join(REPO, 'engine/fixture/projects/kiko'), dir, {
        recursive: true,
      });
      after(() => fs.rmSync(dir, { recursive: true, force: true }));
      const ctx = createContext(dir);
      const rel = 'compositions/depth.tsx';
      const file = path.join(dir, rel);
      const engine = serveEngine(dir);
      after(() => engine.close());
      const run = (op: string, i: Record<string, unknown>) => registry.run(op, { composition: 'depth', ...i }, ctx) as Promise<any>;
      const trace = (...a: unknown[]) => TRACE && console.log(`[seed ${seed}]`, ...a);
      const [W, H, FPS, FRAMES] = [1080, 540, 30, 120];
      const first = fs.readFileSync(file, 'utf8');
      const tally = {
        chosen: 0,
        moved: 0,
        written: 0,
        unseen: 0,
        unread: 0,
        posed: 0,
      };

      // what the Studio holds: the viewpoint on now (none: the camera films), and each opened, as the tools menu keeps them
      /** Where the cameras stand at t, as the overlay draws them, against camera_rig's read at the same frame. */
      const posed = async (t: number) => {
        // where the cameras stand, as the overlay draws them, against camera_rig's read at the same frame
        const frame = Math.round(t * FPS);
        const poses = await engine.poses([frame]);
        const plan = (await run('camera_rig', {
          cuts: true,
          at: t,
        })) as CameraPlan & {
          cameras: { world: { right: Vec; down: Vec } }[];
        };
        assert.equal(poses.active[0], plan.active, `the camera filming at ${t}`);
        for (const c of plan.cameras) {
          const p = poses.cameras.find((x) => x.id === c.id)!.poses[0]!;
          nearAll(p.eye, c.world.eye, 1e-6, `${c.id} eye`);
          nearAll(p.axes[2], c.world.forward, 1e-9, `${c.id} forward`);
          nearAll(p.axes[0], c.world.right, 1e-9, `${c.id} right`);
          nearAll(p.axes[1], c.world.down, 1e-9, `${c.id} down`);
          near(p.roll, c.world.roll, 1e-9, `${c.id} roll`);
          near(p.lens, c.local.lens, 1e-9, `${c.id} lens`);
          near(p.zoom, c.local.zoom, 1e-9, `${c.id} zoom`);
          // its frustum is what it films: the corners on the frame's corners through its own projection
          const fr = frustumOf(p, W, H);
          const want: Pt[] = [
            [0, 0],
            [W, 0],
            [W, H],
            [0, H],
          ];
          fr.corners.forEach((q, i) => nearAll(filmed(p, W, H, q), want[i]!, 1e-6, `${c.id} frustum corner ${i}`));
        }
        tally.posed++;
      };
      let on: Viewpoint | null = null;
      const opened: Partial<Record<Seeing, Viewpoint>> = {};
      let writes = 0;
      /** The composition as on disk, drawn from the viewpoint on now (a load draws through its cameras until told). */
      const reload = async () => {
        await engine.load(rel);
        await engine.viewpoint(on && engineView(on));
      };

      for (let step = 0; step < STEPS; step++) {
        const t = pick(TIMES);
        const frame = Math.round(t * FPS);
        const kind = rnd();
        const before = snapshot(dir);
        await reload();
        if (kind < 0.25) {
          // a viewpoint chosen: opened from the camera filming at the playhead, framing every path, or as it was left
          const s = pick(SEEINGS);
          if (s === 'camera') on = null;
          else {
            const poses = await engine.poses([...pathFrames(FRAMES), frame]);
            const { o, points } = openingOf(poses, frame, W, H);
            on = opened[s] && rnd() < 0.5 ? opened[s]! : fitted(s, o, points);
            opened[s] = on;
          }
          tally.chosen++;
          trace(step, 'choose', s);
        } else if (kind < 0.5) {
          // a camera tool's drag: with the camera filming it would be move_camera (another test's); here only a viewpoint
          if (!on) continue;
          const tool = pick(['orbit', 'pan', 'dolly'] as const);
          let about: Vec | null = null;
          if (tool === 'orbit') {
            // the point under the press, read from the stage drawing from the viewpoint (the same hit a click picks by)
            await engine.viewpoint(engineView(on));
            about = pointUnder(await engine.hit(t, [W * rnd(), H * rnd()]));
            if (about) {
              // it is a point of what is drawn there: seen from the viewpoint, under the press
              assert.ok(project(engineView(on), W, H, about), 'the point under the press is ahead of the viewpoint');
            }
          }
          const by = (rnd() - 0.5) * 120;
          const next = moveView(
            on,
            tool === 'orbit' ? { orbit: { x: by, y: (rnd() - 0.5) * 60 }, about } : tool === 'pan' ? { pan: { x: by, y: by / 2 } } : { dolly: by / 200 },
          );
          // a free view turns about the point pressed, which stays where it was drawn (a front, left or top one first
          // becomes the free one standing farther back: its points move once, as it changes lens)
          if (about && on.name === 'free') {
            const [a, b] = [project(engineView(on), W, H, about), project(engineView(next), W, H, about)];
            if (a && b) nearAll(b.slice(0, 2), a.slice(0, 2), 1e-4, 'an orbit keeps the point pressed where it was');
          }
          on = next;
          opened[on.name] = on;
          tally.moved++;
          trace(step, tool, on.name);
        } else if (kind < 0.8) {
          // an arrow dragged, from the viewpoint on now (or the camera)
          const id = pick(IDS);
          await engine.viewpoint(on && engineView(on));
          const box = (await engine.boxes(t, [id]))[0];
          const d = box?.depth;
          if (!box || !d) {
            tally.unseen++;
            continue;
          }
          if (on) {
            // its geometry is the viewpoint's: the anchor is drawn where the viewpoint sees it, whatever camera films then
            const at = project(engineView(on), W, H, d.pivot);
            assert.ok(at, `${id}'s anchor is ahead of the viewpoint`);
            nearAll(seen(d, d.pivot)!, at.slice(0, 2), 1e-3, `${id} anchor seen from the viewpoint`);
          }
          const hs = handlesOf(d, 64);
          if (!hs.length) {
            tally.unseen++;
            continue;
          }
          const shown = pick(hs);
          const from: Pt = [shown.from[0] + 0.6 * (shown.to[0] - shown.from[0]), shown.from[1] + 0.6 * (shown.to[1] - shown.from[1])];
          const h = grabAxis(hs, from, 7) as Handle;
          const end: Pt = [from[0] + (rnd() - 0.5) * 140, from[1] + (rnd() - 0.5) * 140];
          const m = axisDrag(d, h, from, end);
          const shift = m && tidyShift(m.shift);
          if (!m || !shift || !Object.keys(shift).length) {
            tally.unread++;
            continue;
          }
          const text = fs.readFileSync(file, 'utf8');
          await run('transform_elements', { elements: [id], at: t, shift });
          writes++;
          tally.written++;
          trace(step, 'drag', id, h.axis, shift, on?.name ?? 'camera');
          // only the composition changed (and the history that keeps the step)
          const files = changed(before, snapshot(dir)).filter((f) => !f.startsWith('history/'));
          assert.deepEqual(files, [rel], 'an arrow writes its composition only');
          assert.notEqual(fs.readFileSync(file, 'utf8'), text);
          // drawn again from the same viewpoint: the anchor moved along the axis, and the point pressed is under the
          // pointer's foot on the arrow, as the person saw it
          await reload();
          const e = (await engine.boxes(t, [id]))[0]!.depth!;
          nearAll(e.pivot, movedPivot(d, h.dir, m.by), 0.02, `${id} pivot`);
          const k =
            ((end[0] - h.from[0]) * (h.to[0] - h.from[0]) + (end[1] - h.from[1]) * (h.to[1] - h.from[1])) /
            ((h.to[0] - h.from[0]) ** 2 + (h.to[1] - h.from[1]) ** 2);
          const foot: Pt = [h.from[0] + k * (h.to[0] - h.from[0]), h.from[1] + k * (h.to[1] - h.from[1])];
          nearAll(seen(e, movedPivot(e, h.dir, along(d, h, from)!))!, foot, 0.05, `${id} under the pointer`);
          // what the file says, read as an agent reads it
          const params = (await run('element_params', {
            element: id,
            t,
            stops: false,
          })) as { params: { prop: string; now?: unknown }[] };
          for (const [a, i] of [
            ['x', 0],
            ['y', 1],
            ['z', 2],
          ] as const) {
            const p = params.params.find((q) => q.prop === a || q.prop === `attr:${a}`);
            if (p && typeof p.now === 'number') near(p.now, e.own[i], 0.002, `${id} element_params ${a}`);
          }
          continue;
        } else {
          await posed(t);
        }
        // a viewpoint chosen or moved, or the cameras read, writes nothing anywhere in the project
        assert.deepEqual(changed(before, snapshot(dir)), [], `step ${step} wrote nothing`);
      }
      // and at each moment of the walk once more, whatever it met
      for (const t of TIMES) await posed(t);
      // never in a project file: no file holds a viewpoint's numbers
      if (on) {
        const eye = engineView(on).eye.map((v) => v.toFixed(3));
        for (const f of snapshot(dir).keys())
          assert.ok(!eye.every((v) => fs.readFileSync(path.join(dir, f), 'utf8').includes(v)), `${f} does not hold the viewpoint`);
      }
      // every arrow's write taken back, one undo each: the file the walk began with
      for (let i = 0; i < writes; i++) await registry.run('undo', {}, ctx);
      assert.equal(fs.readFileSync(file, 'utf8'), first, 'undo takes every drag back');
      trace(tally);
      assert.ok(tally.chosen > 0 && tally.written > 0 && tally.posed > 0, `the walk chose, wrote and read: ${JSON.stringify(tally)}`);
    },
  );
