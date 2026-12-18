// The preview's 3D handles (#2000; core/axis-handles.ts, core/axis-rings.ts, studio/features/axis-gizmo.tsx,
// held-axis.ts, transform_elements { shift } and { rotate: { x, y, z } }). Pure geometry first, then a seeded walk on a
// copy of Kiko's `depth`: at 0 and 0.5 s the orbit camera on its turning null films, at 1.5 s no camera does (the
// layers switched into depth see through their own 50 mm lens), at 2 and 3 s the detail camera. Each step picks an
// element, a moment, world or local axes and an arrow or a ring, asks the engine how it is seen (the box the preview's
// stage follows), draws the handles as the Studio does, drags one by a random amount and writes what the Studio writes
// on letting go. Then it checks, against the engine reloading the file: local axes run along the box's own edges as
// drawn (mirrored ones too); an arrow's anchor is where the arrow drawn moved it, under the pointer's foot on the arrow,
// and its corners are the old ones moved along the axis; a ring's mark is taken by that ring and no arrow, the point
// pressed is turned to the pointer, and its corners are the old ones turned about the ring's axis through the point it
// turns about; all seen through the same camera; the file's values are what element_params (an agent's and an MCP
// client's read) says; nothing else in the file changed, keys and links included, only the values the drag changed;
// and one undo takes it back. Rejected edits (a zero depth stretch on the way, a link written in the file, a camera, a
// turn mixed with a move, a stale version) leave the file byte for byte. The flat caption is the control: no handles. Needs moga-gpu built (cd engine && cargo build --release --bin
// moga-gpu, or MOGA_GPU).
//
// Replay: AXIS_SEED=3 AXIS_STEPS=40 AXIS_TRACE=1 node scripts/tests.ts fast test/axis-handles.test.ts
//         AXIS_SEEDS=20 node scripts/tests.ts fast test/axis-handles.test.ts
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  along,
  axisDrag,
  grabAxis,
  handlesOf,
  movedPivot,
  onPlane,
  ownShift,
  seen,
  tidyShift,
  type Depth,
  type Handle,
  type Vec,
} from '../core/axis-handles.ts';
import {
  angleOn,
  anglesOf,
  axesOf,
  grabRing,
  gripOf,
  ownTurn,
  ringMark,
  ringsOf,
  ringTurn,
  tidyTurn,
  turnAbout,
  turnedAngles,
  turnedPoint,
  type AxisSpace,
} from '../core/axis-rings.ts';
import type { Pt } from '../core/preview-boxes.ts';
import { createContext } from '../ops/context.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { registry } from '../ops/registry.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { REPO } from './helpers.ts';
import { serveEngine } from './engine-ask.ts';

const near = (a: number, b: number, eps: number, what = '') => assert.ok(Math.abs(a - b) <= eps, `${what} ${a} is not ${b} (±${eps})`);
const nearAll = (a: readonly number[], b: readonly number[], eps: number, what = '') => a.forEach((v, i) => near(v, b[i]!, eps, `${what}[${i}]`));

/** A camera at (640, 360, 1000) looking down −z with a 1000 px lens on a 1280 × 720 frame: the engine's view map. */
const straight = (pivot: Vec): Depth => ({
  view: [1000, 0, -640, 0, 0, 1000, -360, 0, 0, 0, -1, 1000],
  pivot,
  moves: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  own: pivot,
  plane: [
    [1, 0, 0],
    [0, 1, 0],
  ],
  lens: 'camera',
});

test('an axis seen end on has no arrow; the others are as long as asked on the frame', () => {
  // the anchor on the view axis: z runs straight at the eye
  const d = straight([640, 360, 0]);
  const hs = handlesOf(d, 60);
  assert.deepEqual(
    hs.map((h) => h.axis),
    ['x', 'y'],
  );
  for (const h of hs) near(Math.hypot(h.to[0] - h.from[0], h.to[1] - h.from[1]), 60, 0.5, h.axis);
  // off to the side, z is seen at an angle and gets its arrow
  assert.deepEqual(
    handlesOf(straight([1100, 360, 0]), 60).map((h) => h.axis),
    ['x', 'y', 'z'],
  );
  // behind the eye: nothing
  assert.deepEqual(handlesOf(straight([640, 360, 1200]), 60), []);
});

test('a press takes the nearest arrow on its shaft or tip, the last drawn on a tie, and leaves the anchor to the box', () => {
  const hs = handlesOf(straight([1100, 640, 0]), 60);
  const x = hs.find((h) => h.axis === 'x')!;
  assert.equal(grabAxis(hs, x.to, 4)?.axis, 'x');
  assert.equal(grabAxis(hs, x.from, 4), null);
  assert.equal(grabAxis(hs, [x.to[0], x.to[1] + 20], 4), null);
});

test('a drag reads the pointer back onto the axis, in perspective, and gives up past its vanishing point', () => {
  const d = straight([1100, 360, 0]);
  const z = handlesOf(d, 60).find((h) => h.axis === 'z')!;
  // the anchor dragged to where the axis is drawn 100 px nearer: it is under the pointer there
  const target = seen(d, [1100, 360, 100])!;
  const t = along(d, z, target)!;
  near(t, 100, 1e-6);
  const m = axisDrag(d, z, z.from, target)!;
  nearAll(m.shift, [0, 0, 100], 1e-6);
  // towards the eye's plane the axis runs off to infinity: past the vanishing point nothing is read
  const vanish = seen(d, [1100, 360, -1e9])!;
  assert.equal(along(d, z, [vanish[0] - 50, vanish[1]]), null);
});

test('a move through a turned, mirrored and scaled parent is its own x, y and z; a flattened direction is refused', () => {
  const turn = (v: Vec, deg: number): Vec => {
    const [s, c] = [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180)];
    return [c * v[0] + s * v[2], v[1], -s * v[0] + c * v[2]];
  };
  const d: Depth = { ...straight([900, 300, 0]), moves: [turn([-1.5, 0, 0], 30), [0, 1.5, 0], turn([0, 0, 3], 30)] };
  const s = ownShift(d, [10, 0, 0])!;
  const back = [0, 1, 2].map((i) => d.moves[0][i]! * s[0] + d.moves[1][i]! * s[1] + d.moves[2][i]! * s[2]);
  nearAll(back, [10, 0, 0], 1e-9);
  // a zero depth stretch on the way: x and y still move, z reaches nothing, two own values the same way are ambiguous
  const flat: Depth = {
    ...straight([900, 300, 0]),
    moves: [
      [2, 0, 0],
      [0, 2, 0],
      [0, 0, 0],
    ],
  };
  nearAll(ownShift(flat, [10, 4, 0])!, [5, 2, 0], 1e-9);
  assert.equal(ownShift(flat, [0, 0, 10]), null);
  assert.equal(
    ownShift(
      {
        ...flat,
        moves: [
          [2, 0, 0],
          [4, 0, 0],
          [0, 0, 0],
        ],
      },
      [10, 0, 0],
    ),
    null,
  );
  assert.deepEqual(
    handlesOf(flat, 60).map((q) => q.axis),
    ['x', 'y'],
  );
  assert.deepEqual(tidyShift([1e-9, -2.00004, 3]), { y: -2, z: 3 });
});

test('a ring is round about its axis; local axes turn with the element and its parents, mirrored where it is', () => {
  const d: Depth = {
    ...straight([640, 360, 0]),
    turn: {
      angles: [0, 0, 0],
      parent: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      about: [640, 360, 0],
      mirror: [1, 1],
    },
  };
  // facing the camera, straight ahead: the z ring is round on the frame, x and y are seen nearly edge on, lines
  const rings = ringsOf(d, 90, 'world');
  assert.deepEqual(
    rings.map((g) => [g.axis, g.edgeOn]),
    [
      ['x', true],
      ['y', true],
      ['z', false],
    ],
  );
  const z = rings[2]!;
  for (const p of z.points) near(Math.hypot(p[0] - z.centre[0], p[1] - z.centre[1]), 90, 0.5, 'z ring radius');
  // the z ring dragged a quarter round: the point pressed follows the pointer
  const from = z.points[0]!;
  const to = z.points[18]!;
  const grip = gripOf(d, z, from)!;
  near(ringTurn(d, grip, to, 0)!, 90, 1e-6);
  near(ringTurn(d, grip, to, 0, 15)!, 90, 1e-9);
  // and an edge-on ring dragged along its line turns it, its near side with the hand
  const x = rings[0]!;
  const line = gripOf(d, x, x.points[0]!)!;
  assert.ok('line' in line);
  assert.ok(Math.abs(ringTurn(d, line, [x.points[0]![0] + 20 * line.line[0], x.points[0]![1] + 20 * line.line[1]], 0)!) > 5);
  // turned 30° about y, under a parent turned 90° about z, mirrored along its own x: its local axes
  const turned: Depth = {
    ...d,
    turn: {
      angles: [0, 30, 0],
      parent: [
        [0, 1, 0],
        [-1, 0, 0],
        [0, 0, 1],
      ],
      about: [900, 300, 0],
      mirror: [-1, 1],
    },
  };
  const local = axesOf(turned, 'local')!;
  const c = Math.cos(Math.PI / 6);
  nearAll(local.x, [0, -c, 0.5], 1e-9, 'local x');
  nearAll(local.y, [-1, 0, 0], 1e-9, 'local y');
  nearAll(
    local.z,
    [local.x[1] * local.y[2] - local.x[2] * local.y[1], local.x[2] * local.y[0] - local.x[0] * local.y[2], local.x[0] * local.y[1] - local.x[1] * local.y[0]],
    1e-9,
  );
});

test('a turn about an axis reads back as the nearest rotateX, rotateY and rotate; its own z is its rotate alone', () => {
  const d: Depth = {
    ...straight([900, 300, 0]),
    turn: {
      angles: [-12, 58, 8],
      parent: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      about: [900, 300, 0],
      mirror: [1, 1],
    },
  };
  // about its own z: only rotate moves
  const local = axesOf(d, 'local')!;
  assert.deepEqual(tidyTurn(d.turn!.angles, turnedAngles(d, local.z, 25)!), { z: 25 });
  // about the world's y: the angles turn the element as the turn does
  const a = turnedAngles(d, [0, 1, 0], 40)!;
  const want = turnAbout([0, 1, 0], 40);
  const m = ownTurn(d.turn!.angles);
  const got = ownTurn(a);
  for (let r = 0; r < 3; r++)
    for (let k = 0; k < 3; k++) near(got[r]![k]!, want[r]![0]! * m[0]![k]! + want[r]![1]! * m[1]![k]! + want[r]![2]! * m[2]![k]!, 1e-9);
  // the reading nearest the old angles, across ±180 and the quarter turn about y
  nearAll(anglesOf(ownTurn([170, 10, -170]), [170, 10, -170]), [170, 10, -170], 1e-9);
  nearAll(anglesOf(ownTurn([370, 10, 0]), [365, 0, 0]), [370, 10, 0], 1e-9);
  const lock = anglesOf(ownTurn([20, 90, 5]), [20, 90, 5]);
  nearAll(lock, [20, 90, 5], 1e-6, 'gimbal lock keeps rotate');
  assert.deepEqual(tidyTurn([1, 2, 3], [1.00001, 2, 3.5]), { z: 0.5 });
});

// --- the seeded walk against the engine --------------------------------------------------------------------------

const skip = !fs.existsSync(engineBinary()) && 'moga-gpu is not built';
const SEEDS = process.env.AXIS_SEED ? [Number(process.env.AXIS_SEED)] : Array.from({ length: Number(process.env.AXIS_SEEDS ?? 3) }, (_, i) => i + 1);
const STEPS = Number(process.env.AXIS_STEPS ?? 14);
const TRACE = !!process.env.AXIS_TRACE;

/** Kiko's depth with what the walk needs beside the card: a layer, mirrored, following a turned and scaled null with a
 * keyed z, one whose null flattens depth (its z cannot be written), and one whose x and rotateY are links to the
 * card's. */
const EXTRA = `
    <Null id="tilt" x={300} y={300} z={-50} rotateY={30} rotateX={-15} rotate={12} scale={1.2} scaleX={-1} scaleZ={1.4} />
    <Rect id="tag" threeD parent="tilt" x={40} y={-30} z={[{at:0,value:20},{at:4,value:60}]} w={120} h={80} radius={12} scaleX={-1} fill="#7cf" />
    <Null id="squash" x={700} y={420} scaleZ={0} />
    <Rect id="lost" threeD parent="squash" x={0} y={0} z={30} w={90} h={60} fill="#fc7" />
    <Rect id="linked" threeD x={(t) => prop("card", "x") - 560} y={130} z={40} w={90} h={60} rotateY={(t) => prop("card", "rotateY")} fill="#c7f" />
  </Composition>`;
const IDS = ['card', 'sun', 'halo', 'tag', 'lost', 'linked', 'caption'];
const TIMES = [0, 0.5, 1.5, 2, 3];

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

function kiko() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axis-handles-'));
  fs.cpSync(path.join(REPO, 'engine/fixture/projects/kiko'), dir, { recursive: true });
  const file = path.join(dir, 'compositions/depth.tsx');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\n {2}<\/Composition>/, EXTRA));
  return { dir, file, ctx: createContext(dir) };
}

/** Each element's attributes as written (the source text of each value), by id. */
function attrsOf(text: string): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  // the parser keeps an element's id beside its attributes, not among them
  const walk = (n: TsxNode) => {
    if (n.id) out[n.id] = { ...n.attrs };
    for (const c of n.children ?? []) walk(c);
  };
  for (const r of parseTsx(text).root) walk(r as TsxNode);
  assert.ok(Object.keys(out).length > 5, 'the elements are read with their attributes');
  return out;
}
type TsxNode = { id?: string; attrs: Record<string, string>; children?: TsxNode[] };

/** Where the diagonals of a quad cross. */
function middle(q: Pt[]): Pt {
  const [[ax, ay], [bx, by], [cx, cy], [dx, dy]] = q as [Pt, Pt, Pt, Pt];
  const den = (ax - cx) * (by - dy) - (ay - cy) * (bx - dx);
  const t = ((ax - bx) * (by - dy) - (ay - by) * (bx - dx)) / den;
  return [ax + t * (cx - ax), ay + t * (cy - ay)];
}
/** A frame point taken to its foot on an arrow's line. */
function foot(h: Handle, p: Pt): Pt {
  const [dx, dy] = [h.to[0] - h.from[0], h.to[1] - h.from[1]];
  const k = ((p[0] - h.from[0]) * dx + (p[1] - h.from[1]) * dy) / (dx * dx + dy * dy);
  return [h.from[0] + k * dx, h.from[1] + k * dy];
}

const unit = (v: Vec): Vec => {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
};
const NAMES = { x: 'rotateX', y: 'rotateY', z: 'rotate' } as const;

for (const seed of SEEDS)
  test(`axis handles seed ${seed}: the handles drawn, the TSX written and the corners drawn agree; refused edits change nothing`, { skip }, async () => {
    const rnd = random(seed);
    const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!;
    const { dir, file, ctx } = kiko();
    const engine = serveEngine(dir);
    after(() => engine.close());
    const rel = 'compositions/depth.tsx';
    const run = (op: string, i: Record<string, unknown>) => registry.run(op, { composition: 'depth', ...i }, ctx) as Promise<any>;
    const tally = { written: 0, turned: 0, local: 0, unread: 0, linked: 0, stale: 0, flat: 0, unseen: 0, unmarked: 0, undone: 0 };
    const trace = (...a: unknown[]) => TRACE && console.log(`[seed ${seed}]`, ...a);

    for (let step = 0; step < STEPS; step++) {
      const [t, id] = [pick(TIMES), pick(IDS)];
      const space: AxisSpace = rnd() < 0.5 ? 'world' : 'local';
      const turning = rnd() < 0.5;
      await engine.load(rel);
      const box = (await engine.boxes(t, [id]))[0];
      if (!box) {
        tally.unseen++;
        continue;
      }
      // the flat caption, the control: no handles
      if (id === 'caption') {
        assert.equal(box.depth, undefined, 'the caption is flat');
        tally.flat++;
        continue;
      }
      const d = box.depth;
      assert.ok(d, `${id} at ${t} is in depth: ${JSON.stringify(box)}`);
      assert.ok(d.turn, `${id} at ${t} says how it is turned`);
      // who sees it: no camera films from 1 s to 2 s, so a layer switched into depth sees through its own lens
      assert.equal(d.lens, t >= 1 && t < 2 ? 'own' : 'camera', `${id} at ${t}`);
      // the anchor is drawn where its box is (a rectangle's middle, seen in perspective)
      nearAll(seen(d, d.pivot)!, middle(box.quad), 0.01, `${id} anchor`);
      const axes = axesOf(d, space)!;
      const corners = box.quad.map((q) => onPlane(d, q)!);
      if (space === 'local') {
        // its own axes run along its box's edges as drawn: x from its first corner to its second, y to its last (a
        // mirrored one's x the other way), z across them
        nearAll(axes.x, unit(add3(corners[1]!, corners[0]!, -1)), 1e-6, `${id} local x`);
        nearAll(axes.y, unit(add3(corners[3]!, corners[0]!, -1)), 1e-6, `${id} local y`);
        tally.local++;
      }
      const hs = handlesOf(d, 64, axes);
      // lost's null flattens depth: only a way with no depth in it has an arrow; its world x and y have none, but once
      // the walk has turned it in depth its own axes all do, and it has no arrows of its own (the rings still turn it)
      assert.ok(hs.length >= (id !== 'lost' ? 2 : space === 'world' ? 1 : 0), `${id} at ${t} (${space}) has arrows: ${JSON.stringify(hs)}`);
      // lost's null flattens depth: its own z goes nowhere, so world z has no arrow (x and y still do)
      if (id === 'lost' && space === 'world') assert.ok(!hs.some((q) => q.axis === 'z'), 'no z arrow under a zero depth stretch');
      for (const h of hs) nearAll(h.from, seen(d, d.pivot)!, 1e-6);
      const rings = ringsOf(d, 92, space);
      assert.equal(rings.length, 3, `${id} at ${t} has three rings`);
      for (const g of rings) nearAll(g.centre, seen(d, d.turn.about)!, 1e-9, `${id} ring ${g.axis} centre`);
      const before = fs.readFileSync(file, 'utf8');
      const to = (from: Pt): Pt => [from[0] + (rnd() - 0.5) * 160, from[1] + (rnd() - 0.5) * 160];

      // what the drag writes, and how the corners and the file should come out
      let input: Record<string, unknown>;
      let moved: string[];
      let corner: (c: Vec) => Vec;
      let check: (e: Depth) => void;
      if (!turning && !hs.length) {
        tally.unseen++;
        continue;
      }
      if (!turning) {
        const shown = pick(hs);
        const from: Pt = [shown.from[0] + 0.6 * (shown.to[0] - shown.from[0]), shown.from[1] + 0.6 * (shown.to[1] - shown.from[1])];
        const h = grabAxis(hs, from, 7)!;
        assert.ok(h, 'the press is on an arrow');
        const end = to(from);
        const m = axisDrag(d, h, from, end);
        trace(step, { t, id, space, axis: h.axis, from, end, by: m?.by, shift: m?.shift });
        if (!m) {
          // the pointer past where the axis can be read: nothing is written (an arrow is only drawn where its own
          // values reach, so that is the only way)
          assert.ok(ownShift(d, h.dir), `${id} ${h.axis} has an arrow it can move along`);
          tally.unread++;
          continue;
        }
        const shift = tidyShift(m.shift);
        if (!Object.keys(shift).length) continue;
        input = { shift };
        moved = Object.keys(shift);
        const by = (axis: number) => h.dir[axis]! * m.by;
        corner = (c) => [c[0] + by(0), c[1] + by(1), c[2] + by(2)];
        check = (e) => {
          nearAll(e.pivot, movedPivot(d, h.dir, m.by), 0.02, `${id} pivot`);
          // the point of the axis pressed is now under the pointer's foot on the arrow, as the drag drew it
          nearAll(seen(e, movedPivot(e, h.dir, along(d, h, from)!))!, foot(h, end), 0.05, `${id} under the pointer`);
          nearAll(e.own, [d.own[0] + (shift.x ?? 0), d.own[1] + (shift.y ?? 0), d.own[2] + (shift.z ?? 0)], 0.002, `${id} own`);
        };
      } else {
        const g = pick(rings);
        const from = ringMark(g, rings, hs, 7);
        if (!from) {
          tally.unmarked++;
          continue;
        }
        // its mark is the ring's: no arrow takes it, and no other ring
        assert.equal(grabAxis(hs, from, 7), null, `${id} ${g.axis} ring mark is not on an arrow`);
        assert.equal(grabRing(rings, from, 7), g, `${id} ${g.axis} ring mark takes its ring`);
        const grip = gripOf(d, g, from);
        const end = to(from);
        const deg = grip && ringTurn(d, grip, end, 0, rnd() < 0.2 ? 15 : 0);
        trace(step, { t, id, space, ring: g.axis, edgeOn: g.edgeOn, from, end, deg });
        if (deg === null || deg === undefined) {
          tally.unread++;
          continue;
        }
        if (grip && 'angle' in grip && deg % 15 !== 0) {
          // the point pressed is turned to where the pointer's line of sight meets the ring's plane
          const a = angleOn(d, g, end)!;
          near(((((a - grip.angle - deg) % 360) + 540) % 360) - 180, 0, 1e-6, `${id} ${g.axis} turned to the pointer`);
        }
        const angles = turnedAngles(d, g.n, deg)!;
        const rotate = tidyTurn(d.turn.angles, angles);
        if (!Object.keys(rotate).length) continue;
        // about its own z, only its rotate
        if (space === 'local' && g.axis === 'z') assert.deepEqual(Object.keys(rotate), ['z'], `${id} local z turns its rotate alone`);
        input = { rotate };
        moved = Object.keys(rotate).map((a) => NAMES[a as 'x']);
        corner = (c) => turnedPoint(g, deg, c);
        check = (e) => {
          // its anchor turned about the point it turns about, which stays
          nearAll(e.turn!.about, d.turn!.about, 0.02, `${id} about`);
          nearAll(e.pivot, turnedPoint(g, deg, d.pivot), 0.02, `${id} pivot turned`);
          const want = d.turn!.angles.map((v, i) => v + ((rotate as Record<string, number>)['xyz'[i]!] ?? 0));
          nearAll(e.turn!.angles, want, 0.002, `${id} angles`);
        };
      }

      let refused: Error | null = null;
      try {
        await run('transform_elements', { elements: [id], at: t, ...input });
      } catch (e) {
        refused = e as Error;
      }
      if (refused) {
        // a link written in the file is not overwritten: only the linked layer's x and rotateY refuse
        assert.ok(id === 'linked' && (moved.includes('x') || moved.includes('rotateY')), `${id} ${JSON.stringify(input)} refused: ${refused.message}`);
        assert.match(refused.message, /worked out in the file/);
        assert.equal(fs.readFileSync(file, 'utf8'), before, 'a refused edit leaves the file as it was');
        tally.linked++;
        continue;
      }
      tally.written++;
      if (turning) tally.turned++;

      // what the engine draws from the file now
      await engine.load(rel);
      const after = (await engine.boxes(t, [id]))[0]!;
      check(after.depth!);
      // its corners: the old ones moved along the axis or turned about it, seen through the same camera
      after.quad.forEach((q, i) => nearAll(q, seen(d, corner(corners[i]!))!, 0.05, `${id} corner ${i}`));
      // what the file says, read as an agent and an MCP client read it (element_params at the element's own time)
      const params = (await run('element_params', { element: id, t, stops: false })) as { params: { prop: string; now?: unknown }[] };
      const e = after.depth!;
      const own: Record<string, number> = {
        x: e.own[0],
        y: e.own[1],
        z: e.own[2],
        rotateX: e.turn!.angles[0],
        rotateY: e.turn!.angles[1],
        rotate: e.turn!.angles[2],
      };
      for (const a of moved) {
        const p = params.params.find((q) => q.prop === a || q.prop === `attr:${a}`);
        if (p && typeof p.now === 'number') near(p.now, own[a]!, 0.002, `${id} element_params ${a}`);
      }
      // only what the drag changed in the file (the printer lays the file out again; each value's text is kept):
      // every other element and every other value as it was, links and keys included, and a keyed value still keyed
      const [was, now] = [attrsOf(before), attrsOf(fs.readFileSync(file, 'utf8'))];
      assert.deepEqual(Object.keys(now).sort(), Object.keys(was).sort());
      for (const [el, a] of Object.entries(was)) {
        const mine = el === id ? moved : [];
        const keep = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([k]) => !mine.includes(k)));
        assert.deepEqual(keep(now[el]!), keep(a), `${el}: only ${mine.join(', ') || 'nothing'} changed`);
        for (const k of mine) if (a[k]?.includes('at:')) assert.match(now[el]![k]!, /at:/, `${el}.${k} stays keyed`);
      }

      // one undo takes the whole drag back
      if (rnd() < 0.35) {
        await registry.run('undo', {}, ctx);
        assert.equal(fs.readFileSync(file, 'utf8'), before, 'undo takes the drag back whole');
        tally.undone++;
      }
      // now and then: a drag worked out before another change to the same element (an undo, an agent) is refused
      if (rnd() < 0.3) {
        const base = ((await registry.run('history', { limit: 1 }, ctx)) as { id: string }[])[0]?.id;
        if (base) {
          // another device's (or an agent's) change to the same element lands first
          await run('transform_elements', { elements: [id], at: t, shift: { y: 1 } });
          const kept = fs.readFileSync(file, 'utf8');
          await assert.rejects(
            run('transform_elements', { elements: [id], at: t, ...(rnd() < 0.5 ? { shift: { z: 5 } } : { rotate: { z: 5 } }), base }),
            /changed since/,
          );
          assert.equal(fs.readFileSync(file, 'utf8'), kept, 'a stale drag changes nothing');
          tally.stale++;
        }
      }
    }
    // whatever the walk met, each refusal once more on purpose, the file byte for byte after each
    const before = fs.readFileSync(file, 'utf8');
    await assert.rejects(run('transform_elements', { elements: ['linked'], at: 0, shift: { x: 12 } }), /worked out in the file/);
    await assert.rejects(run('transform_elements', { elements: ['linked'], at: 0, rotate: { y: 12 } }), /worked out in the file/);
    await assert.rejects(run('transform_elements', { elements: ['orbit'], at: 0, shift: { x: 12 } }), /camera|Camera/);
    await assert.rejects(run('transform_elements', { elements: ['orbit'], at: 0, rotate: { x: 12 } }), /camera|Camera/);
    await assert.rejects(run('transform_elements', { elements: ['rig'], at: 0, rotate: { y: 12 } }), /Null/);
    await assert.rejects(run('transform_elements', { elements: ['card'], at: 0, shift: { x: 12 }, move: { x: 1, y: 0 } }), /shift/);
    await assert.rejects(run('transform_elements', { elements: ['card'], at: 0, rotate: { x: 12 }, move: { x: 1, y: 0 } }), /rotate/);
    await assert.rejects(run('transform_elements', { elements: ['card'], at: 0, rotate: { x: 12 }, shift: { x: 1 } }), /shift/);
    assert.equal(fs.readFileSync(file, 'utf8'), before, 'refused edits leave the file byte for byte');
    trace(tally);
    assert.ok(tally.written > 0 && tally.turned > 0, `the walk moved and turned something: ${JSON.stringify(tally)}`);
  });
const add3 = (a: Vec, b: Vec, k = 1): Vec => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
