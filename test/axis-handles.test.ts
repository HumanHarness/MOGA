// The preview's axis handles (#2000; core/axis-handles.ts, studio/features/transform-box.tsx, held-axis.ts,
// transform_elements { shift }). Pure geometry first, then a seeded walk on a copy of Kiko's `depth`: at 0 and 0.5 s
// the orbit camera on its turning null films, at 1.5 s no camera does (the layers switched into depth see through their
// own 50 mm lens), at 2 and 3 s the detail camera. Each step picks an element and a moment, asks the engine how it is
// seen (the box the preview's stage follows), draws its arrows as the Studio does, drags one by a random amount and
// writes what the Studio writes on letting go. Then it checks, against the engine reloading the file: the anchor is
// where the arrow drawn moved it, under the pointer's foot on the arrow; the corners are the old ones moved in depth
// along the axis and seen through the same camera; the file's x, y and z are what element_params (an agent's and an MCP
// client's read) says; nothing else in the file changed, keys and links included; and one undo takes it back. Rejected
// edits (a zero depth stretch on the way, a link written in the file, a stale version) leave the file byte for byte.
// The flat caption is the control: it has no arrows. Needs moga-gpu built (cd engine && cargo build --release --bin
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

// --- the seeded walk against the engine --------------------------------------------------------------------------

const skip = !fs.existsSync(engineBinary()) && 'moga-gpu is not built';
const SEEDS = process.env.AXIS_SEED ? [Number(process.env.AXIS_SEED)] : Array.from({ length: Number(process.env.AXIS_SEEDS ?? 3) }, (_, i) => i + 1);
const STEPS = Number(process.env.AXIS_STEPS ?? 14);
const TRACE = !!process.env.AXIS_TRACE;

/** Kiko's depth with what the walk needs beside the card: a layer following a turned, mirrored and scaled null with a
 * keyed z, one whose null flattens depth (its z cannot be written), and one whose x is a link to the card's. */
const EXTRA = `
    <Null id="tilt" x={300} y={300} z={-50} rotateY={30} rotateX={-15} rotate={12} scale={1.2} scaleX={-1} scaleZ={1.4} />
    <Rect id="tag" threeD parent="tilt" x={40} y={-30} z={[{at:0,value:20},{at:4,value:60}]} w={120} h={80} radius={12} fill="#7cf" />
    <Null id="squash" x={700} y={420} scaleZ={0} />
    <Rect id="lost" threeD parent="squash" x={0} y={0} z={30} w={90} h={60} fill="#fc7" />
    <Rect id="linked" threeD x={(t) => prop("card", "x") - 560} y={130} z={40} w={90} h={60} fill="#c7f" />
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
  const walk = (n: TsxNode) => {
    const id = n.attrs?.id?.replace(/"/g, '');
    if (id) out[id] = Object.fromEntries(Object.entries(n.attrs).filter(([k]) => k !== 'id'));
    for (const c of n.children ?? []) walk(c);
  };
  for (const r of parseTsx(text).root) walk(r as TsxNode);
  return out;
}
type TsxNode = { attrs: Record<string, string>; children?: TsxNode[] };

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

for (const seed of SEEDS)
  test(`axis handles seed ${seed}: the arrows drawn, the TSX written and the corners drawn agree; refused edits change nothing`, { skip }, async () => {
    const rnd = random(seed);
    const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!;
    const { dir, file, ctx } = kiko();
    const engine = serveEngine(dir);
    after(() => engine.close());
    const rel = 'compositions/depth.tsx';
    const run = (op: string, i: Record<string, unknown>) => registry.run(op, { composition: 'depth', ...i }, ctx) as Promise<any>;
    const tally = { written: 0, unread: 0, linked: 0, stale: 0, flat: 0, unseen: 0, undone: 0 };
    const trace = (...a: unknown[]) => TRACE && console.log(`[seed ${seed}]`, ...a);

    for (let step = 0; step < STEPS; step++) {
      const [t, id] = [pick(TIMES), pick(IDS)];
      await engine.load(rel);
      const box = (await engine.boxes(t, [id]))[0];
      if (!box) {
        tally.unseen++;
        continue;
      }
      // the flat caption, the control: no arrows
      if (id === 'caption') {
        assert.equal(box.depth, undefined, 'the caption is flat');
        tally.flat++;
        continue;
      }
      const d = box.depth;
      assert.ok(d, `${id} at ${t} is in depth: ${JSON.stringify(box)}`);
      // who sees it: no camera films from 1 s to 2 s, so a layer switched into depth sees through its own lens
      assert.equal(d.lens, t >= 1 && t < 2 ? 'own' : 'camera', `${id} at ${t}`);
      // the anchor is drawn where its box is (a rectangle's middle, seen in perspective)
      nearAll(seen(d, d.pivot)!, middle(box.quad), 0.01, `${id} anchor`);
      const hs = handlesOf(d, 64);
      assert.ok(hs.length >= 2, `${id} at ${t} has arrows: ${JSON.stringify(hs)}`);
      // lost's null flattens depth: its own z goes nowhere, so world z has no arrow (x and y still do)
      if (id === 'lost') assert.ok(!hs.some((q) => q.axis === 'z'), 'no z arrow under a zero depth stretch');
      for (const h of hs) nearAll(h.from, seen(d, d.pivot)!, 1e-6);
      const shown = pick(hs);
      const from: Pt = [shown.from[0] + 0.6 * (shown.to[0] - shown.from[0]), shown.from[1] + 0.6 * (shown.to[1] - shown.from[1])];
      const h = grabAxis(hs, from, 7)!;
      assert.ok(h, 'the press is on an arrow');
      const to: Pt = [from[0] + (rnd() - 0.5) * 160, from[1] + (rnd() - 0.5) * 160];
      const m = axisDrag(d, h, from, to);
      const before = fs.readFileSync(file, 'utf8');
      trace(step, { t, id, axis: h.axis, from, to, by: m?.by, shift: m?.shift });

      if (!m) {
        // the pointer past where the axis can be read: nothing is written (an arrow is only drawn where its own
        // values reach, so that is the only way)
        assert.ok(ownShift(d, h.dir), `${id} ${h.axis} has an arrow it can move along`);
        tally.unread++;
        continue;
      }
      const shift = tidyShift(m.shift);
      if (!Object.keys(shift).length) continue;
      const corners = box.quad.map((q) => onPlane(d, q)!);
      let refused: Error | null = null;
      try {
        await run('transform_elements', { elements: [id], at: t, shift });
      } catch (e) {
        refused = e as Error;
      }
      if (refused) {
        // a link written in the file is not overwritten: only the linked layer's x refuses
        assert.ok(id === 'linked' && shift.x !== undefined, `${id} ${JSON.stringify(shift)} refused: ${refused.message}`);
        assert.match(refused.message, /worked out in the file/);
        assert.equal(fs.readFileSync(file, 'utf8'), before, 'a refused edit leaves the file as it was');
        tally.linked++;
        continue;
      }
      tally.written++;

      // what the engine draws from the file now
      await engine.load(rel);
      const after = (await engine.boxes(t, [id]))[0]!;
      const e = after.depth!;
      const by = (axis: number) => h.dir[axis]! * m.by;
      nearAll(e.pivot, movedPivot(d, h.dir, m.by), 0.02, `${id} pivot`);
      // the point of the axis pressed is now under the pointer's foot on the arrow, as the drag drew it
      const grabbed = along(d, h, from)!;
      nearAll(seen(e, movedPivot(e, h.dir, grabbed))!, foot(h, to), 0.05, `${id} under the pointer`);
      // its corners: the old ones moved along the axis, seen through the same camera
      after.quad.forEach((q, i) => nearAll(q, seen(d, [corners[i]![0] + by(0), corners[i]![1] + by(1), corners[i]![2] + by(2)])!, 0.05, `${id} corner ${i}`));
      // what the file says, read as an agent and an MCP client read it (element_params at the element's own time)
      const own: Vec = [d.own[0] + (shift.x ?? 0), d.own[1] + (shift.y ?? 0), d.own[2] + (shift.z ?? 0)];
      nearAll(e.own, own, 0.002, `${id} own`);
      const params = (await run('element_params', { element: id, t, stops: false })) as { params: { prop: string; now?: unknown }[] };
      for (const [k, a] of (['x', 'y', 'z'] as const).entries()) {
        if (shift[a] === undefined) continue;
        const p = params.params.find((q) => q.prop === a || q.prop === `attr:${a}`);
        if (p && typeof p.now === 'number') near(p.now, own[k], 0.002, `${id} element_params ${a}`);
      }
      // only what moved changed in the file (the printer lays the file out again; each value's text is kept): every
      // other element and every other value as it was, links and keys included, and a keyed value still keyed
      const [was, now] = [attrsOf(before), attrsOf(fs.readFileSync(file, 'utf8'))];
      assert.deepEqual(Object.keys(now).sort(), Object.keys(was).sort());
      for (const [el, a] of Object.entries(was)) {
        const moved = el === id ? (Object.keys(shift) as string[]) : [];
        const keep = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([k]) => !moved.includes(k)));
        assert.deepEqual(keep(now[el]!), keep(a), `${el}: only ${moved.join(', ') || 'nothing'} changed`);
        for (const k of moved) if (a[k]?.includes('at:')) assert.match(now[el]![k]!, /at:/, `${el}.${k} stays keyed`);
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
          await assert.rejects(run('transform_elements', { elements: [id], at: t, shift: { z: 5 }, base }), /changed since/);
          assert.equal(fs.readFileSync(file, 'utf8'), kept, 'a stale drag changes nothing');
          tally.stale++;
        }
      }
    }
    // whatever the walk met, each refusal once more on purpose, the file byte for byte after each
    const before = fs.readFileSync(file, 'utf8');
    await assert.rejects(run('transform_elements', { elements: ['linked'], at: 0, shift: { x: 12 } }), /worked out in the file/);
    await assert.rejects(run('transform_elements', { elements: ['orbit'], at: 0, shift: { x: 12 } }), /camera|Camera/);
    await assert.rejects(run('transform_elements', { elements: ['card'], at: 0, shift: { x: 12 }, move: { x: 1, y: 0 } }), /shift/);
    assert.equal(fs.readFileSync(file, 'utf8'), before, 'refused edits leave the file byte for byte');
    trace(tally);
    assert.ok(tally.written > 0, `the walk wrote something: ${JSON.stringify(tally)}`);
  });
