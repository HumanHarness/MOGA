// Who has the preview's frame and how each gesture ends (#1801; studio/features/frame-gesture.ts,
// formal/frame-gesture/FrameGesture.tla). Two parts:
//
// 1. A seeded random walk of the hand and the Studio around it: the real arbiter (frame-gesture.ts) and the real held
//    value table (held-value.ts), with the preview's glue as camera-tool.tsx, preview.tsx, text-edit.tsx, store.ts show
//    and preview-stage.ts's load carry it (camera drags left, middle and wheel with its rest, the transform box's drag,
//    a click and a double click on a text that opens a field, typing, Escape, the responder taken away, the tool
//    switched, another tab to the front, rig and pick answers in any order, an orbit's point under its press (#1768)
//    answered late, out of order or for a load no longer on, writes coming back late, and an outside write: undo, an
//    agent or an MCP client moving a cut so another camera films). After every step the model's promises are checked.
//    The same walk with the arbiter taken out (the code before #1801) must break one, and with a point answer taken by
//    whichever drag is on (not the press that asked) must break AboutIsOwn.
//      FRAME_SEED=7 FRAME_STEPS=400 FRAME_TRACE=1 node scripts/tests.ts fast test/frame-gesture.test.ts
//      FRAME_SEEDS=500 node scripts/tests.ts fast test/frame-gesture.test.ts
// 2. The operations under it on a copy of Kiko's `depth` (orbit at 0 s, detail from 2 s): a cut moved by an outside
//    write between the rig being read and the move being written, and a copy of the composition with the same ids.
//    The files on disk, the history and undo are read back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { frameGestures, type Ending, type FrameGestures } from '../studio/features/frame-gesture.ts';
import { holder, type Adapter } from '../studio/features/held-value.ts';
import { createContext } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';

type Comp = 'A' | 'B';
type Cam = 'c1' | 'c2';
/** ab: the press whose point an orbit turns about (0: the camera's own point). */
type Write = { key: string; by: number; v: number; comp: Comp; cam: Cam | null; ab: number };
/** about: as camera-tool.tsx's CameraDrag, the point it turns about by the press that asked for it, until answered. */
type Drag = { id: number; kind: 'left' | 'middle' | 'wheel'; comp: Comp; rig: Cam | null; moved: boolean; token: number; about: number | 'asking' };
type Box = { id: number; comp: Comp; moved: boolean };
type Field = { id: number; comp: Comp; typed: boolean; landed: boolean };

/** A small seeded generator (mulberry32), so a seed replays the same walk. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A stand-in for the arbiter as the code was before #1801: nothing takes the frame, nothing is ended from outside. */
const none = (): FrameGestures => {
  const a = frameGestures();
  return { ...a, take: () => 1, mine: () => true, done: () => {}, leave: () => false, cancel: () => false, field: () => {}, fieldDone: () => {} };
};

/** One walk: the steps it took and the first promise broken, if any. */
async function walk(seed: number, steps: number, arbiter: () => FrameGestures, tuneByLoad = true, ownAbout = true) {
  const r = rng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
  const owner = arbiter();
  const held = holder(() => {});
  const flush = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  };

  let front: Comp = 'A';
  let gen = 0;
  let tool: 'camera' | 'select' = 'camera';
  const down = new Set<'L' | 'M'>();
  let over = true;
  const filming: Record<Comp, Cam> = { A: 'c1', B: 'c1' };
  let cd: Drag | null = null;
  let td: Box | null = null;
  let resting = false;
  let pressed = 0;
  let field: Field | null = null;
  let last: { gen: number; answered: boolean } | null = null;
  let n = 0;
  const gcomp = new Map<number, Comp>();
  const gcam = new Map<number, Cam>();
  const writes: Write[] = [];
  const escaped = new Set<number>();
  let tuned: { on: Comp; key: string } | null = null;
  let shown: Comp | null = null;
  const back: (() => void)[] = []; // writes on their way: each answers true when its turn comes
  const loaded: (() => void)[] = []; // settles waiting for the stage to load what was written
  const pending: { id: number; comp: Comp; cam: Cam | null; d: Drag }[] = [];
  // points asked of the stage and not answered yet: the drag that asked, and the load it asked on
  const asks: { d: Drag; gen: number }[] = [];
  // the orbit drawn now: whose drag, about whose point
  let drawnAbout: { by: number; ab: number } | null = null;
  const doubles: [number, number][] = [];
  const trace: string[] = [];
  /** What the walk reached: each step that did something, each kind of write, and the interruptions that mattered. */
  const hits = new Map<string, number>();
  const hit = (k: string) => hits.set(k, (hits.get(k) ?? 0) + 1);

  // held-value adapters, as held-camera.ts, held-transform.ts and held-tsx.ts draw and write
  const adapter = (key: 'cam' | 'tr' | 'text', id: number, comp: Comp, cam: Cam | null, landed = () => false): Adapter => ({
    key,
    frame: 'tuned',
    doc: () => (landed() ? 'words' : undefined),
    draw: (v) => {
      if (key === 'cam' && Array.isArray(v)) drawnAbout = { by: id, ab: (v as [number, number])[1] };
      tuned = { on: comp, key };
      shown = comp; // posted to the stage, which shows the front: another composition's value is drawn there
    },
    write: (v) => {
      const [moved, ab] = Array.isArray(v) ? (v as [number, number]) : [v as number, 0];
      writes.push({ key, by: id, v: moved, comp, cam, ab });
      return new Promise<boolean>((ok) => back.push(() => ok(true)));
    },
    settle: (written) =>
      new Promise<void>(
        (done) =>
          void written.then(() =>
            loaded.push(() => {
              if (tuned?.key === key) {
                tuned = null;
                shown = null;
              }
              if (key === 'text' && field?.id === id) field.landed = true;
              done();
            }),
          ),
      ),
    drop: () => {},
    undraw: () => {
      if (tuned?.key === key) {
        tuned = null;
        shown = null;
      }
    },
  });
  // an orbit is drawn once its rig and its point are both in (camera-tool.tsx draw)
  const holdCam = (d: Drag) => d.about !== 'asking' && held.hold(adapter('cam', d.id, d.comp, d.rig), [d.id, d.about]);
  const holdBox = (b: Box) => held.hold(adapter('tr', b.id, b.comp, null), b.id);

  // camera-tool.tsx
  const camOver = (d: Drag) => {
    cd = null;
    resting = false;
    owner.done(d.token);
  };
  const camRelease = () => {
    const d = cd;
    if (!d) return false;
    camOver(d);
    if (d.moved && d.rig && d.about !== 'asking') void held.commit('cam');
    else if (d.moved) pending.push({ id: d.id, comp: d.comp, cam: d.rig, d });
    return true;
  };
  let escaping = false;
  const camCancel = () => {
    const d = cd;
    if (!d) return;
    camOver(d);
    if (escaping) escaped.add(d.id);
    if (d.moved && d.rig && d.about !== 'asking') held.cancel('cam');
  };
  const begin = (kind: Drag['kind']) => {
    if (tool !== 'camera') return null;
    // the code before kept #1807's own end: a camera drag still on is written before another begins
    if (arbiter === none && cd) camRelease();
    const d: Drag = { id: ++n, kind, comp: front, rig: null, moved: kind === 'wheel', token: 0, about: kind === 'left' ? 'asking' : 0 };
    if (kind === 'left') asks.push({ d, gen });
    gcomp.set(d.id, front);
    d.token = owner.take(kind === 'left' ? 'camera' : kind === 'middle' ? 'pan' : 'wheel', (how) => {
      if (cd !== d) return;
      if (how === 'commit') camRelease();
      else camCancel();
    });
    cd = d;
    resting = kind === 'wheel';
    return d;
  };
  const wheelDone = () => resting && camRelease();
  // transform-box.tsx
  const boxRelease = () => {
    const b = td;
    td = null;
    if (b?.moved) void held.commit('tr');
  };
  const boxCancel = () => {
    const b = td;
    td = null;
    if (!b) return;
    if (escaping) escaped.add(b.id);
    if (b.moved) held.cancel('tr');
  };
  // text-edit.tsx
  const textAt = (f: Field) => adapter('text', f.id, f.comp, null, () => f.landed);
  const finishField = () => {
    const f = field;
    if (!f) return;
    owner.fieldDone();
    field = null;
    if (f.comp !== front) return void held.cancel('text');
    if (f.typed) {
      held.hold(textAt(f), f.id);
      void held.commit('text');
    }
  };
  const cancelField = () => {
    const f = field;
    if (!f) return;
    owner.fieldDone();
    field = null;
    if (escaping) escaped.add(f.id);
    held.cancel('text');
  };
  // preview.tsx's canvas
  const endPress = (how: Ending) => {
    pressed = 0;
    if (how === 'commit') boxRelease();
    else boxCancel();
  };
  const grant = () => {
    finishField();
    pressed = owner.take('pick', endPress);
    wheelDone();
  };

  const steps_: Record<string, () => boolean> = {
    pressLeft: () => {
      if (down.has('L') || !over) return false;
      down.add('L');
      grant();
      if (!begin('left')) {
        td = { id: ++n, comp: front, moved: false };
        gcomp.set(td.id, front);
      }
      return true;
    },
    moveLeft: () => {
      if (!down.has('L')) return false;
      if (cd?.kind === 'left') {
        cd.moved = true;
        if (cd.rig) holdCam(cd);
        return true;
      }
      if (!pressed || !td) return true;
      td.moved = true;
      holdBox(td);
      return true;
    },
    releaseLeft: () => {
      if (!down.has('L')) return false;
      down.delete('L');
      if (cd?.kind === 'left' && camRelease()) return true;
      const p = pressed;
      pressed = 0;
      if (!p) return true; // ended from outside: the rest of the press does nothing
      owner.done(p);
      boxRelease();
      return true;
    },
    terminate: () => {
      if (!down.has('L')) return false;
      down.delete('L');
      if (cd?.kind === 'left') camCancel();
      if (pressed) owner.done(pressed);
      endPress('cancel');
      return true;
    },
    pressMiddle: () => {
      if (down.has('M')) return false;
      down.add('M');
      return true;
    },
    moveMiddle: () => {
      if (!down.has('M') || !over) return false;
      if (!cd) {
        if (resting) return true;
        begin('middle');
        return true;
      }
      if (cd.kind !== 'middle') return true;
      cd.moved = true;
      if (cd.rig) holdCam(cd);
      return true;
    },
    releaseMiddle: () => {
      if (!down.has('M')) return false;
      down.delete('M');
      if (over && cd?.kind === 'middle') camRelease();
      return true;
    },
    leave: () => {
      over = !over;
      if (!over && cd?.kind === 'middle') camRelease(); // cameraLeave
      if (over && !down.has('M') && cd?.kind === 'middle') camRelease();
      return true;
    },
    wheel: () => {
      if (!over || tool !== 'camera') return false;
      if (!resting) {
        if (cd) return true;
        begin('wheel');
        return true;
      }
      cd!.moved = true;
      if (cd!.rig) holdCam(cd!);
      return true;
    },
    wheelRests: () => {
      if (!resting) return false;
      wheelDone();
      return true;
    },
    escape: () => {
      escaping = true;
      if (cd || td) hit('escape over a gesture');
      try {
        if (field) cancelField();
        else if (!owner.cancel() && arbiter === none) {
          // the code before: Escape lets the pick go and the gesture goes on, which the person meant to let go
          for (const id of [cd?.id, td?.id]) if (id) escaped.add(id);
        }
      } finally {
        escaping = false;
      }
      return true;
    },
    tool: () => {
      tool = tool === 'camera' ? 'select' : 'camera';
      return true;
    },
    click: () => {
      if (tool !== 'select' || down.has('L') || !over) return false;
      grant();
      const p = pressed;
      pressed = 0;
      owner.done(p);
      if (last) {
        const was = last;
        last = null;
        if (was.gen === gen) {
          doubles.push([was.gen, gen]);
          hit('double click');
          if (was.answered && !field) {
            field = { id: ++n, comp: front, typed: false, landed: false };
            gcomp.set(field.id, front);
            owner.field((how) => (how === 'commit' ? finishField() : cancelField()));
          }
        }
      } else last = { gen, answered: false };
      return true;
    },
    pickCame: () => {
      if (!last || last.answered) return false;
      // stageOwner: an answer for a load no longer on is dropped
      if (last.gen === gen) last.answered = true;
      else last = null;
      return true;
    },
    type: () => {
      if (!field || field.comp !== front) return false;
      field.typed = true;
      held.hold(textAt(field), field.id);
      return true;
    },
    blur: () => {
      if (!field) return false;
      finishField();
      return true;
    },
    front: () => {
      if (cd || td || field) hit('front over a gesture');
      owner.leave(); // store.ts show
      front = front === 'A' ? 'B' : 'A';
      gen++;
      // preview-stage.ts tuneForLoad: the load carries the tune only into the composition it was tuned on
      shown = tuned && (!tuneByLoad || tuned.on === front) ? tuned.on : null;
      return true;
    },
    rig: () => {
      if (!cd || cd.rig) return false;
      cd.rig = filming[cd.comp];
      gcam.set(cd.id, cd.rig);
      if (cd.moved) holdCam(cd);
      return true;
    },
    pendingRig: () => {
      const p = pending.find((x) => !x.cam);
      if (!p) return false;
      p.cam = filming[p.comp];
      gcam.set(p.id, p.cam);
      hit('rig after release');
      return true;
    },
    pendingWrite: () => {
      // it waits for its rig and its own point (camera-tool.tsx cameraRelease)
      const i = pending.findIndex((x) => x.cam && x.d.about !== 'asking');
      if (i < 0) return false;
      const [p] = pending.splice(i, 1);
      // move_camera names the camera the rig read, about the point its own press asked for
      writes.push({ key: 'cam', by: p!.id, v: p!.id, comp: p!.comp, cam: p!.cam, ab: p!.d.about as number });
      return true;
    },
    pointCame: () => {
      // the stage answers one point asked, in any order; for a load no longer on, nothing (the camera's own point)
      if (!asks.length) return false;
      const [a] = asks.splice(Math.floor(r() * asks.length), 1);
      const p = a!.gen === gen ? a!.d.id : 0;
      if (cd !== a!.d) hit('point after its drag');
      if (ownAbout) {
        // camera-tool.tsx begin: the answer is the asking drag's, drawn only while it has the frame
        a!.d.about = p;
        if (cd === a!.d && owner.mine(a!.d.token) && cd.moved && cd.rig) holdCam(cd);
      } else {
        // the code without it: one slot the drag on now reads, whoever asked
        if (pending.some((x) => x.d === a!.d) && a!.d.about === 'asking') a!.d.about = p;
        if (cd?.about === 'asking') {
          cd.about = p;
          if (cd.moved && cd.rig) holdCam(cd);
        }
      }
      return true;
    },
    writeBack: () => {
      if (!back.length) return false;
      back.splice(Math.floor(r() * back.length), 1)[0]!();
      return true;
    },
    stageLoaded: () => {
      if (!loaded.length) return false;
      loaded.shift()!();
      return true;
    },
    outside: () => {
      // undo, an agent or an MCP client moves a cut: another camera films; the stage in front reloads
      const c = pick(['A', 'B'] as const);
      filming[c] = filming[c] === 'c1' ? 'c2' : 'c1';
      if (c === front) gen++;
      return true;
    },
  };
  // the double click that opens a field takes several steps in a row: those come up more often
  const names = [...Object.keys(steps_), 'click', 'click', 'pickCame', 'type', 'tool', 'pointCame'];

  const broken = (): string | null => {
    if (!down.size && !resting && (cd || td || held.state('cam') === 'holding' || held.state('tr') === 'holding')) return 'NothingLeftHeld';
    for (const w of writes) {
      if (w.by !== w.v || w.comp !== gcomp.get(w.v)) return 'WriteIsOwn';
      if (w.key === 'cam' && w.cam !== (gcam.get(w.v) ?? null)) return 'WriteIsOwn';
      if (w.ab !== 0 && w.ab !== w.v) return 'AboutIsOwn';
    }
    if (held.state('cam') === 'holding' && drawnAbout && drawnAbout.ab !== 0 && drawnAbout.ab !== drawnAbout.by) return 'AboutIsOwn';
    const ids = writes.map((w) => w.v);
    if (new Set(ids).size !== ids.length) return 'OneWritePerGesture';
    if (shown && shown !== front) return 'DrawnOnFront';
    if (writes.some((w) => escaped.has(w.v))) return 'EscapedNeverWritten';
    if (field?.typed && held.state('text') !== 'holding') return 'FieldEndsFirst';
    if (doubles.some(([a, b]) => a !== b)) return 'NoStaleDouble';
    return null;
  };

  for (let i = 0; i < steps; i++) {
    const name = pick(names);
    let did = false;
    try {
      did = steps_[name]!();
    } catch (e) {
      return { trace: [...trace, name], broken: 'table: ' + (e as Error).message, hits, writes };
    }
    if (!did) continue;
    await flush();
    trace.push(name);
    hit(name);
    const b = broken();
    if (b) return { trace, broken: b, hits, writes };
  }
  return { trace, broken: null as string | null, hits, writes };
}

const SEEDS = Number(process.env.FRAME_SEEDS ?? 200);
const ONE = process.env.FRAME_SEED;
const STEPS = Number(process.env.FRAME_STEPS ?? 200);

test(`the frame's gestures keep their promises (${ONE ? `seed ${ONE}` : `${SEEDS} seeds`}, ${STEPS} steps)`, async () => {
  const reached = new Map<string, number>();
  for (const seed of ONE ? [Number(ONE)] : Array.from({ length: SEEDS }, (_, i) => i + 1)) {
    const { trace, broken, hits, writes } = await walk(seed, STEPS, frameGestures);
    for (const [k, v] of hits) reached.set(k, (reached.get(k) ?? 0) + v);
    for (const w of writes) {
      reached.set('write ' + w.key, (reached.get('write ' + w.key) ?? 0) + 1);
      if (w.ab) reached.set('write about its point', (reached.get('write about its point') ?? 0) + 1);
    }
    if (process.env.FRAME_TRACE) console.log(`seed ${seed}: ${trace.join(' ')}`);
    assert.equal(
      broken,
      null,
      `seed ${seed} broke ${broken} after ${trace.length} steps: ${trace.slice(-12).join(' ')}\n` +
        `replay: FRAME_SEED=${seed} FRAME_STEPS=${STEPS} FRAME_TRACE=1 node scripts/tests.ts fast test/frame-gesture.test.ts`,
    );
  }
  if (process.env.FRAME_TRACE) console.log(Object.fromEntries(reached));
  // a walk that never reached these proves nothing about them
  if (!ONE)
    for (const k of [
      'write cam',
      'write tr',
      'write text',
      'write about its point',
      'double click',
      'rig after release',
      'point after its drag',
      'front over a gesture',
      'escape over a gesture',
      'outside',
    ])
      assert.ok((reached.get(k) ?? 0) > 0, `the walk never reached: ${k}`);
});

test('the same walk without the arbiter or the load rule breaks a promise (the code before #1801)', async () => {
  const found = new Map<string, number>();
  for (let seed = 1; seed <= 300 && found.size < 4; seed++) {
    const a = await walk(seed, STEPS, none);
    if (a.broken && !found.has(a.broken)) found.set(a.broken, seed);
    const b = await walk(seed, STEPS, frameGestures, false);
    if (b.broken && !found.has('load:' + b.broken)) found.set('load:' + b.broken, seed);
  }
  // without the arbiter Escape, a pan over an open field and another tab each break theirs; without the load rule a
  // write on its way is drawn on the composition brought to the front
  if (process.env.FRAME_TRACE) console.log(Object.fromEntries(found));
  assert.ok(
    [...found.keys()].some((k) => !k.startsWith('load:')),
    JSON.stringify([...found]),
  );
  assert.ok(found.has('load:DrawnOnFront'), JSON.stringify([...found]));
});

test("the same walk with an orbit's point taken by whichever drag is on breaks AboutIsOwn (#1768)", async () => {
  let found: { seed: number; trace: string[] } | null = null;
  for (let seed = 1; seed <= 1000 && !found; seed++) {
    // two orbits and an answer between them take a longer walk
    const a = await walk(seed, STEPS * 3, frameGestures, true, false);
    if (a.broken === 'AboutIsOwn') found = { seed, trace: a.trace };
  }
  assert.ok(found, 'no seed of 1000 turned a drag about another press');
  if (process.env.FRAME_TRACE) console.log(`seed ${found.seed}: ${found.trace.slice(-12).join(' ')}`);
});

test('the arbiter: one gesture at a time, the field first, leave and cancel', () => {
  const log: string[] = [];
  const a = frameGestures((m) => log.push(m));
  a.field((how) => log.push('field ' + how));
  const pan = a.take('pan', (how) => log.push('pan ' + how));
  assert.deepEqual(log, ['field commit']);
  const box = a.take('transform', (how) => log.push('box ' + how));
  assert.deepEqual(log.slice(1), ['pan commit']);
  assert.equal(a.mine(pan), false);
  assert.equal(a.mine(box), true);
  a.done(pan); // a late release of the pan does not free the box's frame
  assert.equal(a.now(), 'transform');
  assert.equal(a.cancel(), true);
  assert.deepEqual(log.slice(2), ['box cancel']);
  assert.equal(a.cancel(), false);
  a.take('wheel', (how) => log.push('wheel ' + how));
  a.field((how) => log.push('field2 ' + how));
  assert.equal(a.leave(), true);
  assert.deepEqual(log.slice(3), ['field2 commit', 'wheel commit']);
  assert.equal(a.now(), 'idle');
  assert.equal(a.fieldOpen(), false);
});

// --- the operations under it, on a copy of Kiko's depth --------------------------------------------------------------

function kiko() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-gesture-'));
  fs.cpSync(path.join(REPO, 'engine/fixture/projects/kiko'), dir, { recursive: true });
  // a copy with the same ids, as a duplicated composition or a template's has
  const src = fs.readFileSync(path.join(dir, 'compositions/depth.tsx'), 'utf8');
  fs.writeFileSync(path.join(dir, 'compositions/depth-copy.tsx'), src.replace('id="depth"', 'id="depth-copy"'));
  return { dir, ctx: createContext(dir) };
}
const read = (dir: string, name: string) => fs.readFileSync(path.join(dir, 'compositions', name + '.tsx'), 'utf8');
const line = (text: string, id: string) => text.split('\n').find((l) => l.includes(`<Camera id="${id}"`)) ?? '';

test('a cut moved between the rig and the write: the move lands on the camera the rig read, named', async () => {
  const { dir, ctx } = kiko();
  const rig = (await registry.run('camera_rig', { composition: 'depth', at: 0.5 }, ctx)) as { camera: string };
  assert.equal(rig.camera, 'orbit');
  // an outside write (an agent, an MCP client, an undo) brings the detail camera forward: it films at 0.5 s now
  await registry.run('set_tsx_attr', { path: 'compositions/depth.tsx', element: 'detail', attr: 'start', value: '{0}' }, ctx);
  const after = (await registry.run('camera_rig', { composition: 'depth', at: 0.5 }, ctx)) as { camera: string };
  assert.equal(after.camera, 'detail');
  const before = read(dir, 'depth');
  const copy = read(dir, 'depth-copy');
  // what the preview's camera tool writes for a drag let go before its rig came (camera-tool.tsx cameraRelease)
  await registry.run('move_camera', { composition: 'depth', camera: rig.camera, at: 0.5, pan: { x: 40, y: 0 } }, ctx);
  const moved = read(dir, 'depth');
  assert.notEqual(line(moved, 'orbit'), line(before, 'orbit'), 'the camera the rig read moved');
  assert.equal(line(moved, 'detail'), line(before, 'detail'), 'the camera filming now did not');
  assert.equal(read(dir, 'depth-copy'), copy, 'the copy with the same ids is untouched');
  // one change, taken back by one undo
  await registry.run('undo', {}, ctx);
  assert.equal(read(dir, 'depth'), before);
  // without the name the same write moves whichever camera films when it lands: the detail camera
  await registry.run('move_camera', { composition: 'depth', at: 0.5, pan: { x: 40, y: 0 } }, ctx);
  const unnamed = read(dir, 'depth');
  assert.equal(line(unnamed, 'orbit'), line(before, 'orbit'));
  assert.notEqual(line(unnamed, 'detail'), line(before, 'detail'));
});

test('a move written for one composition never lands on its copy with the same ids, and undo takes back only it', async () => {
  const { dir, ctx } = kiko();
  const a = read(dir, 'depth');
  const b = read(dir, 'depth-copy');
  await registry.run('move_camera', { composition: 'depth-copy', camera: 'orbit', at: 0.2, dolly: 80 }, ctx);
  assert.equal(read(dir, 'depth'), a);
  assert.notEqual(read(dir, 'depth-copy'), b);
  await registry.run('move_camera', { composition: 'depth', camera: 'orbit', at: 0.2, orbit: { x: 6, y: 0 } }, ctx);
  const both = read(dir, 'depth-copy');
  await registry.run('undo', {}, ctx);
  assert.equal(read(dir, 'depth'), a);
  assert.equal(read(dir, 'depth-copy'), both);
});
