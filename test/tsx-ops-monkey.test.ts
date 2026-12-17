// The operations on a TSX composition under random sequences (docs/decisions/gpu-engine.md, 1.0 item 1, step 4): the
// timeline's, the element edits and the composition's, what the Studio's newer gestures write (a text's 逐字动画 group,
// #1779; a text typed where it is drawn, #1743; issue 1805), each with inputs picked from the file as it is now, as an agent
// or the Studio sends them. After every step: a step that was taken leaves a file the compiler takes with no error, in
// its canonical layout; one that was refused leaves the file as it was; and undo puts back the file before the step,
// redo the one after. Seeded, so a failing seed replays (SEED=7 runs that one alone); SEEDS=20 STEPS=80 for a longer run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import v8 from 'node:v8';
import vm from 'node:vm';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { forgetMemos } from '../ops/memo.ts';
import { parseTsx, printTsx } from '../ops/tsx-parse.ts';
import { sourceOf, valueOf } from '../core/tsx-values.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import type { Lint } from '../core/chat-rpc.ts';
import { addUnitValue, removeAnimator, SPLITS, UNIT_VALUES } from '../core/text-animator.ts';

const SEEDS = Number(process.env.SEEDS ?? 4);
const STEPS = Number(process.env.STEPS ?? 40);
const ONLY = process.env.SEED === undefined ? null : Number(process.env.SEED);

const SOURCE = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={8}>
    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />
    <Group id="card" start={1} duration={4}>
      <Rect id="plate" w={200} h={100} x={[{ at: 0, value: 200 }, { at: 2, value: 1000 }]} y={200} fill="#6b4f8a" />
      <Text id="label" text="Hello" x={300} y={200} size={48} color="#ffffff" />
    </Group>
    <Ellipse id="dot" w={40} h={40} x={[{ at: 0, value: 100 }, { at: 1, value: 400 }]} y={500} fill="#ffcc00" start={2} duration={3} />
  </Composition>
);
`;

const random = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
};

type Step = { op: string; input: Record<string, unknown>; typed?: boolean };

/** What a person may type into a text on the frame. */
const WORDS = ['', 'Hi', '让它动起来', 'a "quoted" word', 'braces {x} </Text>', 'two\nlines', "it's 100%", '🎬 emoji', 'C:\\new', 'R&amp;D & co'];

/** Every element with its path of ids (without the composition's), and the keyed attributes it has. */
function elements(text: string) {
  const root = parseTsx(text).root[0]!;
  const out: { path: string; el: TsxEl; keys: { attr: string; at: number[] }[] }[] = [];
  const walk = (list: TsxEl[], up: string[]) => {
    for (const el of list) {
      const p = [...up, el.id];
      const keys = Object.entries(el.attrs).flatMap(([attr, src]) => {
        const v = valueOf(src);
        return v.kind === 'keys' ? [{ attr, at: v.stops.map((s) => s.at) }] : [];
      });
      out.push({ path: [root.id, ...p].join('/'), el, keys });
      walk(el.children, p);
    }
  };
  walk(root.children, []);
  return out;
}

/** A step picked from the file as it is: an operation and inputs that name what is there. */
function pickStep(r: () => number, text: string): Step {
  const pick = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)]!;
  const all = elements(text);
  const top = all.filter((e) => e.path.split('/').length === 2);
  const drawn = all.filter((e) => e.el.tag !== 'Group');
  const keyed = all.filter((e) => e.keys.length);
  const texts = all.filter((e) => e.el.tag === 'Text');
  const written = (e: (typeof all)[number] | undefined) => new Set(Object.keys(e?.el.attrs ?? {}));
  const elementOf = (e: (typeof all)[number] | undefined) => e?.path.split('/').slice(1).join('/') ?? 'ground';
  const any = pick(all.length ? all : top);
  const name = any?.path ?? 'film/ground';
  // with no text left, the text steps put one back first, as a person adds a text before animating it
  const aText = (): Step => ({ op: 'add_elements', input: { start: 0, items: [{ kind: 'text' }] } });
  const onText = (f: () => Step) => () => (texts.length ? f() : aText());
  const steps: (() => Step)[] = [
    () => ({ op: 'move_elements', input: { elements: [name], by: Math.round(r() * 40 - 20) } }),
    () => ({ op: 'trim_elements', input: { elements: [name], edge: pick(['head', 'tail']), by: Math.round(r() * 30 - 15) } }),
    () => ({ op: 'split_element', input: { element: name, at: +(r() * 8).toFixed(2) } }),
    () => ({ op: 'delete_elements', input: { elements: [pick(top)?.path ?? name] } }),
    () => {
      const e = pick(keyed.length ? keyed : all);
      const k = e?.keys[0];
      return {
        op: 'move_keyframes',
        input: { keys: [{ element: e?.path ?? name, value: k?.attr ?? 'x', t: k?.at.at(-1) ?? 0 }], by: Math.round(r() * 20 - 10) },
      };
    },
    () => {
      const e = pick(keyed.length ? keyed : all);
      const k = e?.keys[0];
      return {
        op: 'ease_keyframes',
        input: { keys: [{ element: e?.path ?? name, value: k?.attr ?? 'x', t: k?.at[0] ?? 0 }], ease: pick(['linear', 'smooth', 'out']) },
      };
    },
    () => {
      const e = pick(keyed.length ? keyed : all);
      const k = e?.keys[0];
      return { op: 'delete_keyframes', input: { keys: [{ element: e?.path ?? name, value: k?.attr ?? 'x', t: k?.at[0] ?? 0 }] } };
    },
    () => ({
      op: 'set_param',
      input: {
        element: pick(drawn.length ? drawn : all)?.path ?? name,
        name: pick(['x', 'y', 'opacity']),
        value: Math.round(r() * 600),
        ...(r() < 0.5 ? { t: +(r() * 2).toFixed(2) } : {}),
      },
    }),
    () => ({ op: 'set_props', input: { element: pick(drawn.length ? drawn : all)?.path ?? name, props: { opacity: +r().toFixed(2) } } }),
    () => ({ op: 'edit_elements', input: { elements: [{ element: name, start: +(r() * 3).toFixed(2), end: +(3 + r() * 4).toFixed(2) }] } }),
    () => ({ op: 'edit_elements', input: { elements: [{ element: name, order: pick(['front', 'back', 'forward', 'backward']) }] } }),
    () => ({ op: 'move_element', input: { element: name, into: '' } }),
    () => ({ op: 'group_elements', input: { elements: [pick(top)?.path ?? name] } }),
    () => ({ op: 'ungroup_elements', input: { group: pick(all.filter((e) => e.el.tag === 'Group'))?.path ?? name } }),
    () => ({
      op: 'set_keyframe',
      input: { element: pick(drawn.length ? drawn : all)?.path ?? name, prop: 'scale', to: +(0.5 + r()).toFixed(2), at: +(r() * 2).toFixed(2) },
    }),
    () => ({ op: 'add_elements', input: { start: +(r() * 5).toFixed(2), items: [{ kind: pick(['text', 'shape']) }] } }),
    () => ({ op: 'paste_elements', input: { elements: [pick(top)?.path ?? name], at: +(r() * 4).toFixed(2) } }),
    () => ({
      op: 'paste_keyframes',
      input: { at: +(r() * 4).toFixed(2), keys: [{ element: pick(drawn.length ? drawn : all)?.path ?? name, value: 'opacity', t: 0, v: +r().toFixed(2) }] },
    }),
    () => ({
      op: 'transform_elements',
      input: { elements: [pick(drawn.length ? drawn : all)?.path ?? name], at: +(r() * 6).toFixed(2), move: { x: Math.round(r() * 40 - 20), y: 0 } },
    }),
    () => ({ op: 'set_format', input: { width: pick([1280, 1080, 1920]), height: pick([720, 1080, 1920]) } }),
    () => ({ op: 'put_composition', input: { name: 'film', tsx: text.replace(/duration=\{[\d.]+\}/, `duration={${pick([4, 6, 8, 10])}}`) } }),
    () => ({ op: 'add_note', input: { t: +(r() * 6).toFixed(2), text: 'monkey', element: name.split('/').slice(1).join('/') || undefined } }),
    () => ({ op: 'revert', input: { commit: 'HEAD' } }),
    () => ({ op: 'new_composition', input: { name: `part-${Math.floor(r() * 4)}`, tsx: true, duration: pick([1, 2]) } }),
    // camera and null layers (issue 1637): added, linked to a parent beside them (kept where they are, or not), moved
    () => ({ op: 'add_camera', input: { lens: pick([24, 50, 85]), at: +(r() * 4).toFixed(2) } }),
    () => ({ op: 'add_null', input: { x: Math.round(r() * 1280), y: Math.round(r() * 720) } }),
    () => {
      const e = pick(top);
      const beside = top.filter((x) => x !== e && x.path.split('/').length === e?.path.split('/').length);
      return { op: 'set_parent', input: { element: e?.path ?? name, parent: pick([...beside.map((x) => x.el.id), null]) ?? null, keep: r() < 0.7 } };
    },
    // the camera tools (issue 1639): the filming camera orbited, panned or dollied, or aimed at a layer
    () => ({
      op: 'move_camera',
      input: {
        ...pick([
          { orbit: { x: Math.round(r() * 60 - 30), y: Math.round(r() * 30 - 15) } },
          { pan: { x: Math.round(r() * 200 - 100), y: Math.round(r() * 200 - 100) } },
          { dolly: Math.round(r() * 400 - 200) },
        ]),
        at: +(r() * 4).toFixed(2),
      },
    }),
    () => ({ op: 'look_at', input: { elements: [pick(top)?.el.id ?? name], at: +(r() * 4).toFixed(2) } }),
    () => ({
      op: 'set_props',
      input: {
        element: pick(top)?.path ?? name,
        props: { z: Math.round(r() * 400 - 200), rotateY: Math.round(r() * 120 - 60), rotateX: Math.round(r() * 60 - 30) },
      },
    }),
    // the 逐字动画 group (#1779): a unit value added from +, the split and stagger changed, the stagger bar dragged, the
    // animator taken away from the header's menu
    onText(() => {
      const t = pick(texts);
      const u = pick([...UNIT_VALUES]);
      return { op: 'set_tsx_attrs', input: { sets: addUnitValue(written(t), u.attr, +(r() * 2).toFixed(2)).map((x) => ({ element: elementOf(t), ...x })) } };
    }),
    onText(() => {
      const t = pick(texts);
      return {
        op: 'set_tsx_attrs',
        input: {
          sets: [
            { element: elementOf(t), attr: 'split', value: JSON.stringify(pick([...SPLITS])) },
            { element: elementOf(t), attr: 'stagger', value: `{${pick([0, 0.02, 0.06, 0.3, -0.04])}}` },
          ],
        },
      };
    }),
    onText(() => {
      const t = pick(texts);
      const gone = removeAnimator(written(t));
      return { op: 'set_tsx_attrs', input: { sets: (gone.length ? gone : [{ attr: 'stagger', value: null }]).map((x) => ({ element: elementOf(t), ...x })) } };
    }),
    // a text typed where it is drawn (#1743): any words, quotes, braces and new lines among them
    onText(() => ({
      op: 'set_tsx_attrs',
      typed: true,
      input: {
        sets: [{ element: elementOf(pick(texts)), attr: 'text', value: sourceOf({ kind: 'text', text: pick(WORDS) }) }],
      },
    })),
  ];
  return pick(steps)();
}

/** One seed's walk; answers the slowest step's time and what it was. */
async function walk(seed: number): Promise<{ ms: number; what: string }> {
  let slowest = { ms: 0, what: '' };
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, printTsx(parseTsx(SOURCE)));
  const ctx = createContext(dir);
  const r = random(seed);
  const read = () => fs.readFileSync(file, 'utf8');
  const ran: string[] = [];
  // a context holds its renderer's proxy queue until closed, as the Studio's server closes one it stops serving
  try {
    for (let k = 0; k < STEPS; k++) {
      const before = read();
      const step = pickStep(r, before);
      const what = `seed ${seed} step ${k}: ${step.op} ${JSON.stringify(step.input)}`;
      const began = performance.now();
      let taken = true;
      if (step.op === 'revert') step.input.commit = ((await registry.run('history', {}, ctx)) as { id: string }[])[0]?.id ?? '';
      try {
        const where = step.op === 'revert' ? {} : step.op === 'set_tsx_attrs' ? { path: 'compositions/film.tsx' } : { composition: 'film' };
        await registry.run(step.op, { ...where, ...step.input }, ctx);
      } catch {
        taken = false;
      }
      const after = read();
      if (!taken) {
        assert.equal(after, before, `${what}: refused, yet the file changed`);
        // whatever a person types is written as typed
        assert.ok(!step.typed, `${what}: words typed were refused`);
        continue;
      }
      ran.push(step.op);
      const ms = performance.now() - began;
      if (ms > slowest.ms) slowest = { ms, what };
      assert.equal(printTsx(parseTsx(after)), after, `${what}: not in the canonical layout`);
      const lint = (await registry.run('lint', { composition: 'film' }, ctx)) as Lint;
      const errors = lint.issues.filter((x) => x.severity === 'error');
      assert.deepEqual(errors, [], `${what}: the file does not compile\n${after}`);
      // the notes on it are placed on the file as it is now
      await registry.run('list_notes', { composition: 'film' }, ctx);
      if (after === before) continue;
      await registry.run('undo', {}, ctx);
      assert.equal(read(), before, `${what}: undo did not put back the file before it`);
      await registry.run('redo', {}, ctx);
      assert.equal(read(), after, `${what}: redo did not bring the step back`);
    }
  } finally {
    await ctx.renderer.close();
    forgetMemos(dir);
  }
  assert.ok(ran.length >= STEPS / 4, `seed ${seed}: only ${ran.length} of ${STEPS} steps were taken (${[...new Set(ran)].join(', ')})`);
  return slowest;
}

for (let seed = 1; seed <= SEEDS; seed++) {
  if (ONLY !== null && seed !== ONLY) continue;
  test(`seed ${seed}: each operation on a TSX composition leaves a file that compiles, or nothing changed; undo and redo step through`, async () => {
    await walk(seed);
  });
}

/** The heap after a full collection, in MB. */
function heap() {
  v8.setFlagsFromString('--expose-gc');
  (vm.runInNewContext('gc') as () => void)();
  return process.memoryUsage().heapUsed / 2 ** 20;
}

// Walking more seeds keeps no more memory than walking a few: what a step makes is let go (no growing cache, listener
// or watcher per project). LEAK_SEEDS=40 for a longer run; the slowest step is printed.
if (ONLY === null)
  test('walking more seeds holds no more memory', async () => {
    const extra = Number(process.env.LEAK_SEEDS ?? 20);
    // the first walks compile and warm what every later one reuses
    for (let k = 0; k < 4; k++) await walk(900 + k);
    const before = heap();
    let slowest = { ms: 0, what: '' };
    for (let k = 1; k <= extra; k++) {
      const s = await walk(1000 + k);
      if (s.ms > slowest.ms) slowest = s;
    }
    const grew = heap() - before;
    console.log(`heap grew ${grew.toFixed(1)} MB over ${extra} seeds; slowest step ${slowest.ms.toFixed(0)} ms: ${slowest.what}`);
    // a project left in memory each walk is about 0.4 MB; warm, twenty walks move the heap by under 2 MB
    assert.ok(grew < extra / 4, `the heap grew ${grew.toFixed(1)} MB over ${extra} seeds`);
  });
