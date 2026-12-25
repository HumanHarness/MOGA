// What a hand does in the graph view (studio/features/graph-gesture.ts, docs/decisions/nodes.md TB11): the gesture table
// walked at random (a move it does not have throws, one gesture at a time), a wire let go over every input of every
// fixture's layers either gives the edit core/node-edits.ts takes or a reason and no edit, a wire cut likewise, every
// kind the add row offers is added as the add row sends it, new ids are free, and a held drag near an edge scrolls on
// toward that edge only. formal/graph-held models the same hand with TLC.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from 'esbuild';
import path from 'node:path';
import { parseTsx } from '../ops/tsx-parse.ts';
import { addNode, broken, chainAfter, deleteNodes, graphOf, linkNodes, setDrawn, unlinkNodes, type NodeEdit } from '../core/node-edits.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import {
  COMP_ATTRS,
  compChoices,
  compLinkAsk,
  compUnlinkAsk,
  ADD_ALONE,
  ADD_TAKING,
  dragSession,
  edgePan,
  GESTURE,
  gestures,
  insertAsk,
  linkAsk,
  movedTo,
  newId,
  STARTS,
  unlinkAsk,
  boxesIn,
  howOf,
  nextSel,
  rectOf,
  wireChoices,
  type Gesture,
} from '../studio/features/graph-gesture.ts';
import { BOX_W, boxHeight, compLayers, layerGraph, splicePlaces } from '../studio/features/graph-model.ts';

const DIR = path.join(import.meta.dirname, '../engine/fixture/source');
const layers = fs
  .readdirSync(DIR)
  .filter((f) => f.endsWith('.tsx'))
  .flatMap((f) => {
    const walk = (els: TsxEl[]): TsxEl[] => els.flatMap((e) => (e.tag === 'Layer' ? [e, ...walk(e.children)] : walk(e.children)));
    return walk(parseTsx(fs.readFileSync(path.join(DIR, f), 'utf8')).root).map((l) => ({ name: `${f} ${l.id}`, l }));
  });

const fixtureComps = fs
  .readdirSync(DIR)
  .filter((f) => f.endsWith('.tsx'))
  .map((f) => ({ name: f, l: compLayers(parseTsx(fs.readFileSync(path.join(DIR, f), 'utf8'))) }));

/** What core/node-edits.ts does with an edit, as write_tsx_nodes would. */
function apply(layer: TsxEl, e: NodeEdit) {
  if (e.edit === 'link') return linkNodes(layer, e.from, e.to);
  if (e.edit === 'unlink') return unlinkNodes(layer, e.from, e.to);
  if (e.edit === 'drawn') return setDrawn(layer, e.node, e.drawn);
  if (e.edit === 'add') return addNode(layer, e.node, e.inputs);
  if (e.edit === 'delete') return deleteNodes(layer, e.nodes);
  if (e.edit === 'order' && 'after' in e) return chainAfter(layer, e.node, e.after);
  throw new Error(`not sent by the graph view: ${e.edit}`);
}

test('the gesture table at random: one gesture at a time, a move it lacks throws', () => {
  const said: string[] = [];
  const m = gestures((s) => said.push(s));
  const all = Object.keys(GESTURE) as Gesture[];
  let seed = 7;
  const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
  let at: Gesture = 'idle';
  for (let i = 0; i < 5000; i++) {
    const to = all[rnd(all.length)]!;
    const can = (GESTURE[at] as readonly Gesture[]).includes(to);
    if (can) {
      m.move(at, to);
      at = to;
    } else assert.throws(() => m.move(at, to), /cannot go/);
    // a gesture never starts from inside another
    if (at !== 'idle') for (const other of all) if (other !== at && other !== 'idle') assert.equal(m.can(at, other), false);
  }
  assert.ok(said.length > 0);
});

test('every fixture: a wire let go over each input gives an edit the layer takes, or why and nothing', () => {
  let ok = 0;
  let no = 0;
  for (const { name, l } of layers) {
    const g = layerGraph(l, null);
    for (const from of g.boxes.filter((b) => b.out))
      for (const to of g.boxes)
        for (const port of ['in', ...to.ports.map((p) => p.name)]) {
          const a = linkAsk(l, from.id, { node: to.id, port });
          assert.ok(a, `${name}: over ${to.id} says something`);
          if ('edit' in a) {
            const w = apply(l, a.edit);
            assert.ok(w.ok, `${name}: ${from.id} → ${to.id}.${port} was offered but ${w.ok ? '' : w.why}`);
            ok++;
          } else {
            assert.ok(a.why.length > 0);
            no++;
          }
        }
    assert.equal(linkAsk(l, 'x', null), null, 'over nothing: nothing');
  }
  assert.ok(ok > 10 && no > 10, `both kinds seen (${ok} taken, ${no} refused)`);
});

test('every fixture: cutting each wire gives an edit the layer takes, or why', () => {
  let ok = 0;
  for (const { name, l } of layers)
    for (const w of layerGraph(l, null).wires.filter((x) => !x.through)) {
      const a = unlinkAsk(l, w);
      if ('edit' in a) {
        const r = apply(l, a.edit);
        // a port left short is refused by the file, with why; the graph view says it
        if (r.ok) ok++;
        else assert.ok(r.why.length > 0, name);
      } else assert.ok(a.why.length > 0);
    }
  assert.ok(ok > 5);
});

test('every kind the add row offers is added as it sends it, with a free id', () => {
  for (const { name, l } of layers) {
    const ids = l.children.map((c) => c.id);
    for (const k of ADD_ALONE) {
      const id = newId(k, ids);
      assert.ok(!ids.includes(id));
      const w = addNode(l, { id, tag: k, attrs: STARTS[k] });
      assert.ok(w.ok, `${name}: ${k} ${w.ok ? '' : w.why}`);
      assert.equal(graphOf(w.ok ? w.layer : l).drawn.at(-1), id, 'drawn on top');
    }
    const shape = graphOf(l).nodes.find((n) => n.tag === 'Rect' || n.tag === 'Ellipse' || n.tag === 'Star');
    if (!shape) continue;
    for (const k of ADD_TAKING) {
      const w = addNode(l, { id: newId(k, ids), tag: k, attrs: STARTS[k] }, [shape.id]);
      assert.ok(w.ok, `${name}: ${k} taking ${shape.id}: ${w.ok ? '' : w.why}`);
    }
  }
  assert.equal(newId('Rect', ['rect1', 'rect2', 'rect4']), 'rect3');
});

test('a box moved lands on whole points, never left of or above the canvas; a drag scrolls on only near an edge', () => {
  assert.deepEqual(movedTo({ x: 10, y: 10 }, 5.4, -30), { x: 15, y: 0 });
  const size = { width: 800, height: 600 };
  assert.deepEqual(edgePan({ x: 400, y: 300 }, size), { x: 0, y: 0 });
  assert.ok(edgePan({ x: 2, y: 300 }, size).x < 0);
  assert.ok(edgePan({ x: 798, y: 300 }, size).x > 0);
  assert.ok(edgePan({ x: 400, y: 598 }, size).y > 0);
  assert.equal(edgePan({ x: 400, y: 598 }, size).x, 0);
});

test("the composition's graph: a wire between layers sets a parent or a matte, never a loop, and cuts only those", () => {
  const L = (id: string, attrs: Record<string, string> = {}): TsxEl => ({ id, tag: 'Layer', attrs, children: [] });
  const layers = [L('a'), L('b', { parent: `{ref('a')}` }), L('c', { parent: `{ref("b")}`, matte: `{ref('a')}` })];
  // c follows b follows a: a following c would loop, a following b too; b already follows a
  assert.ok('why' in compLinkAsk(layers, 'c', 'a', 'parent'));
  assert.ok('why' in compLinkAsk(layers, 'b', 'a', 'parent'));
  assert.ok('why' in compLinkAsk(layers, 'a', 'b', 'parent'));
  assert.ok('why' in compLinkAsk(layers, 'a', 'a', 'matte'));
  assert.deepEqual(compLinkAsk(layers, 'a', 'c', 'parent'), { set: { element: 'c', attr: 'parent', value: '{ref("a")}' }, replaces: 'b' });
  assert.deepEqual(compLinkAsk(layers, 'b', 'c', 'matte'), { set: { element: 'c', attr: 'matte', value: '{ref("b")}' }, replaces: 'a' });
  // a matte the other way round is refused
  assert.ok('why' in compLinkAsk([L('x', { matte: `{ref('y')}` }), L('y')], 'x', 'y', 'matte'));
  assert.deepEqual(compUnlinkAsk({ from: 'a', to: 'c', attr: 'matte' }), { set: { element: 'c', attr: 'matte', value: null } });
  assert.ok('why' in compUnlinkAsk({ from: 'a', to: 'c', attr: 'opacity' }));
  // over every fixture: whatever is asked is either a value or why, and its value names the layer it came from
  for (const { l } of fixtureComps) {
    for (const a of l)
      for (const b of l)
        for (const attr of COMP_ATTRS) {
          const r = compLinkAsk(l, a.id, b.id, attr);
          if ('set' in r) assert.equal(r.set.value, `{ref("${a.id}")}`);
          else assert.ok(r.why.length > 0);
        }
  }
});

test("a layer's parent or matte chosen from its box's dropdown: 无, the others, the one now, and why not", () => {
  const L = (id: string, attrs: Record<string, string> = {}): TsxEl => ({ id, tag: 'Layer', attrs, children: [] });
  const layers = [L('a'), L('b', { parent: `{ref('a')}` }), L('c', { parent: `{ref("b")}` })];
  const p = compChoices(layers, 'b', 'parent');
  assert.deepEqual(
    p.map((x) => [x.from, x.now]),
    [
      [null, false],
      ['a', true],
      ['c', false],
    ],
  );
  // 无 takes it away; c follows b, so b following c would loop
  assert.deepEqual(p[0]!.set, { element: 'b', attr: 'parent', value: null });
  assert.ok(p[2]!.why && !p[2]!.set);
  // a matte: none now, so 无 writes nothing; any other layer writes it
  const m = compChoices(layers, 'a', 'matte');
  assert.deepEqual(m[0], { from: null, now: true });
  assert.deepEqual(m[1]!.set, { element: 'a', attr: 'matte', value: '{ref("b")}' });
});

test('a press picks alone, Shift adds, ⌘/Ctrl takes in or out', () => {
  assert.equal(howOf(undefined), 'only');
  assert.equal(howOf({ shift: true }), 'add');
  assert.equal(howOf({ control: true }), 'toggle');
  assert.equal(howOf({ platform: true, shift: true }), 'toggle');
  assert.deepEqual(nextSel(['a', 'b'], 'c', 'only'), ['c']);
  assert.deepEqual(nextSel(['a'], 'b', 'add'), ['a', 'b']);
  assert.deepEqual(nextSel(['a', 'b'], 'b', 'add'), ['a', 'b']);
  assert.deepEqual(nextSel(['a', 'b'], 'a', 'toggle'), ['b']);
  assert.deepEqual(nextSel(['b'], 'a', 'toggle'), ['b', 'a']);
});

test('every fixture: a box drawn round each box picks it, one drawn either way round picks the same', () => {
  for (const { name, l } of layers) {
    const g = layerGraph(l, null);
    for (const b of g.boxes) {
      const a = { x: b.x + 4, y: b.y + 4 };
      const z = { x: b.x + 10, y: b.y + 10 };
      assert.ok(boxesIn(rectOf(a, z), g.boxes).includes(b.id), `${name} ${b.id}`);
      assert.deepEqual(boxesIn(rectOf(z, a), g.boxes), boxesIn(rectOf(a, z), g.boxes));
    }
    // a box drawn round everything picks every box
    const corner = { x: Math.max(...g.boxes.map((b) => b.x)) + 1, y: Math.max(...g.boxes.map((b) => b.y)) + 1 };
    const all = rectOf({ x: Math.min(...g.boxes.map((b) => b.x)), y: Math.min(...g.boxes.map((b) => b.y)) }, corner);
    assert.equal(boxesIn(all, g.boxes).length, g.boxes.length);
  }
});

test('every fixture: each right-click choice is an edit the layer takes, and each wire a drag could write is offered', () => {
  for (const { name, l } of layers) {
    const g = layerGraph(l, null);
    for (const b of g.boxes) {
      if (!b.out) continue;
      const offered = wireChoices(l, g.boxes, b.id);
      for (const c of offered) for (const p of c.ports) assert.ok(apply(l, p.edit).ok, `${name} ${b.id} → ${c.node}.${p.port}`);
      for (const t of g.boxes)
        for (const p of t.ports) {
          const a = linkAsk(l, b.id, { node: t.id, port: p.name });
          if (t.id !== b.id && a && 'edit' in a)
            assert.ok(
              offered.some((c) => c.node === t.id && c.ports.some((x) => x.port === p.name)),
              `${name} ${b.id} → ${t.id}`,
            );
        }
    }
  }
});

test('Escape ends the drag once, ignores a late release and leaves the next drag usable', () => {
  let escape: (() => void) | undefined;
  const finishes: boolean[] = [];
  const hand = dragSession(
    (cancel) => {
      escape = cancel;
      return () => {
        escape = undefined;
      };
    },
    (cancelled) => finishes.push(cancelled),
  );
  hand.start();
  escape!();
  assert.equal(hand.active(), false);
  assert.equal(escape, undefined);
  hand.release();
  hand.cancel();
  assert.deepEqual(finishes, [true]);
  hand.start();
  hand.release();
  assert.equal(escape, undefined);
  assert.deepEqual(finishes, [true, false]);
});

test('a short wire makes room through the next boxes, leaving the source and other rows in place', () => {
  const layer = layers.find(({ name }) => name === 'layers.tsx title')!.l;
  const boxes = layerGraph(layer, null).boxes;
  const source = boxes.find((b) => b.id === 'title-draw')!;
  const node = 'title-glow';
  const row = [node, 'title-shadow', 'title-out'];
  const next = boxes.map((b) => (b.id === 'title-out' ? { ...b, x: source.x + 2 * (BOX_W + 40) } : b));
  const other = { ...source, id: 'other', x: source.x + BOX_W, y: source.y + 2 * Math.max(...boxes.map(boxHeight)) };
  const changes = splicePlaces({ ...layerGraph(layer, null), boxes: [...next, other] }, node, source.id, { x: source.x + BOX_W / 2, y: source.y });
  assert.deepEqual(Object.keys(changes), row);
  let x = source.x;
  for (const id of row) {
    assert.ok(changes[id]!.x >= x + BOX_W);
    x = changes[id]!.x;
  }
  assert.deepEqual(splicePlaces({ ...layerGraph(layer, null), boxes: next }, node, source.id, { x: x + BOX_W, y: source.y }), {});
});

test('every fixture: an effect let go over each wire moves into the chain there, or the wire takes none', () => {
  let moved = 0;
  for (const { name, l } of layers) {
    const g = layerGraph(l, null);
    for (const e of graphOf(l).effects)
      for (const w of g.wires) {
        const ask = insertAsk(l, e.id, w);
        if (!ask) continue;
        const done = apply(l, ask.edit);
        assert.ok(done.ok, `${name} ${e.id} onto ${w.from}→${w.to}`);
        if (!done.ok) continue;
        moved++;
        assert.deepEqual(broken(done.layer), [], `${name} ${e.id} onto ${w.from}→${w.to}`);
        // it now takes what the wire came from
        const now = done.layer.children.find((c) => c.id === e.id)!;
        assert.match(now.attrs.in!, new RegExp(`['"]${w.from}['"]`));
      }
    // a shape never goes into the chain
    for (const n of graphOf(l).nodes) for (const w of g.wires) assert.equal(insertAsk(l, n.id, w), null);
  }
  assert.ok(moved > 0, 'some effect moved along a chain');
});

test('seed 2292: mount, grant, move, Escape, blur, terminate, release, unmount and late release', () => {
  const actions = ['mount', 'grant', 'move', 'escape', 'blur', 'terminate', 'release', 'unmount', 'late'] as const;
  let seed = 2292;
  let bindings = 0;
  let writes = 0;
  let expected = 0;
  let moved = false;
  let held = false;
  let hand: ReturnType<typeof dragSession> | undefined;
  let stale: (() => void) | undefined;
  let escape: (() => void) | undefined;
  const mount = () =>
    dragSession(
      (cancel) => {
        bindings++;
        escape = cancel;
        return () => {
          bindings--;
          escape = undefined;
        };
      },
      (cancelled) => {
        if (!cancelled && moved) writes++;
      },
    );
  for (let step = 0; step < 5000; step++) {
    seed = (seed * 16807) % 2147483647;
    const action = actions[seed % actions.length]!;
    if (action === 'mount') hand ??= mount();
    else if (action === 'late') stale?.();
    else if (hand) {
      if (action === 'grant') {
        if (!held) moved = false;
        held = true;
        hand.start();
      } else if (action === 'move') {
        if (hand.active()) moved = true;
      } else {
        if (action === 'release') {
          if (held && moved) expected++;
          hand.release();
        } else if (action === 'escape') escape?.();
        else hand.cancel();
        held = false;
        if (action === 'unmount') {
          stale = hand.release;
          hand = undefined;
        }
      }
    }
    assert.equal(bindings, Number(held), `step ${step} ${action}`);
    assert.equal(writes, expected);
    assert.equal(hand?.active() ?? false, held);
  }
  hand?.cancel();
  assert.equal(bindings, 0);
  assert.ok(expected > 0);
});

test('the mounted drag restores edge pan, releases Escape and ignores late events on every cancellation path', async () => {
  // Run the Studio responder with a headless host for focus, cleanup and keys.
  const bundle = await build({
    stdin: {
      contents: "export { drag, gestureNow } from './graph-surface.tsx'; export { unmount, keys } from 'nsh';",
      resolveDir: path.join(import.meta.dirname, '../studio/features'),
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    tsconfigRaw: {},
    plugins: [
      {
        name: 'headless-graph',
        setup(builder) {
          builder.onResolve({ filter: /^(nsh|\.\.\/(scope|ui\/(zoom|cursors)))$/ }, () => ({ path: 'host', namespace: 'host' }));
          builder.onLoad({ filter: /.*/, namespace: 'host' }, () => ({
            contents: `
            let dispose;
            export const cleanup = f => dispose = f, unmount = () => dispose();
            export const keys = new Set(), keymap = { bind(k, f) { keys.add(f); return () => keys.delete(f); } };
            export const scoped = x => Object.assign(() => x, { set: v => x = v });
            export const signal = scoped, inContent = e => e, dragCursor = () => {}, View = () => {};
          `,
          }));
        },
      },
    ],
  });
  const { drag, gestureNow, unmount, keys } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0]!.contents).toString('base64'));
  for (const reason of ['blur', 'unmount', 'terminate', 'escape']) {
    let pan = { x: 20, y: 20 };
    let focused = false;
    const events: string[] = [];
    const { props } = drag({ pan: () => pan, zoom: () => 1, size: () => ({ width: 400, height: 400 }), setPan: (p: typeof pan) => (pan = p) }, 'moving', {
      near: () => ({ x: 350, y: 50 }),
      move: () => events.push('move'),
      end: () => events.push('end'),
      cancel: () => events.push('cancel'),
    });
    props.ref({ focus: () => (focused = true) });
    props.onResponderGrant({ pageX: 10, pageY: 10 });
    props.onResponderMove({ pageX: 60, pageY: 10 });
    assert.ok(focused && pan.x > 20);
    assert.equal(keys.size, 1);
    events.length = 0;
    if (reason === 'blur') props.onBlur();
    if (reason === 'unmount') unmount();
    if (reason === 'terminate') props.onResponderTerminate();
    if (reason === 'escape') for (const cancel of keys) cancel();
    props.onResponderMove({ pageX: 65, pageY: 10 });
    props.onResponderRelease();
    if (reason !== 'unmount') unmount();
    assert.deepEqual(events, ['cancel'], reason);
    assert.deepEqual(pan, { x: 20, y: 20 });
    assert.equal(keys.size, 0);
    assert.equal(gestureNow(), 'idle');
  }
});
