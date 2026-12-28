// Shared values (core/tsx-shared.ts) under random edits: a file whose elements name file-level consts, and the same file
// with each value written on its element, take the same edits and must stay the same film. A move, trim, split, held frame
// or speed is its element's alone; a value or key saved on an attribute naming a const reaches every attribute naming it;
// a formula or a removal is that attribute's own. After each step the shared file, printed and read again, holds what it
// held. Seeded: SEED=<n> walks one seed, SEEDS and STEPS more and longer ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTsx } from '../ops/tsx-parse.ts';
import { setAttr } from '../core/tsx-attr.ts';
import { freezeFrame } from '../core/tsx-freeze.ts';
import { inlineShared, nameIn, sharedValues } from '../core/tsx-shared.ts';
import { setSpeed } from '../core/tsx-speed.ts';
import { timeEdit } from '../core/tsx-time.ts';
import { valueAt, valueOf } from '../core/tsx-values.ts';
import { printTree, type TsxEl, type TsxTree } from '../core/tsx-tree.ts';

const SEEDS = process.env.SEED ? [Number(process.env.SEED)] : Array.from({ length: Number(process.env.SEEDS ?? 150) }, (_, k) => k + 1);
const STEPS = Number(process.env.STEPS ?? 25);

const SOURCE = `const fade = [{ at: 0, value: 0 }, { at: 2, value: 1 }]; // the entrance
const slide = [
  { at: 0, value: 100 },
  { at: 1.5, value: 300, ease: "ease-out" },
  { at: 3, value: 200 },
];
const half = 0.5;
export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={20}>
    <Group id="folder">
      <Group id="inner">
        <Rect id="deep" w={40} h={40} fill="#fff" opacity={fade} x={slide} start={1} duration={4} />
        <Rect id="still" w={40} h={40} fill="#fff" opacity={half} />
      </Group>
      <Rect id="timed" w={40} h={40} fill="#fff" x={slide} start={2} duration={5} />
    </Group>
    <Video id="clip" src="media/a.mp4" start={1} duration={6} opacity={fade} />
    <Layer id="layer" start={2} duration={6} opacity={fade} x={slide}>
      <Rect id="node" w={40} h={40} fill="#fff" opacity={fade} />
      <Draw id="draw" in={[ref("node")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>
    <Group id="own">
      <Rect id="held" w={40} h={40} fill="#fff" opacity={fade} x={slide} start={3} duration={6} />
    </Group>
  </Composition>
);
`;

type Result = { ok: true; tree: TsxTree } | { ok: false; why: string };
type Named = { id: string; attr: string; name: string };
const written = (tree: TsxTree): TsxEl[] => tree.root.map((e) => inlineShared(tree, e));
/** Every element by its path: a split's two parts hold children of the same ids. */
const every = (els: TsxEl[], at = ''): { id: string; el: TsxEl }[] => els.flatMap((el) => [{ id: at + el.id, el }, ...every(el.children, `${at}${el.id}/`)]);
const named = (tree: TsxTree): Named[] => {
  const consts = sharedValues(tree);
  return every(tree.root).flatMap(({ id, el }) =>
    Object.entries(el.attrs).flatMap(([attr, src]) => {
      const name = nameIn(src);
      return name !== undefined && consts.has(name) ? [{ id, attr, name }] : [];
    }),
  );
};

/** The keys a shared value holds and those of its element once cut: the first part of a split (or before a
 * held frame) goes on naming the const, whose keys past the cut it never plays, where keys of its own end at the cut. */
function playsAlike(shared: string, own: string): boolean {
  const [a, b] = [valueOf(shared, 30), valueOf(own, 30)];
  if (a.kind !== 'keys' || b.kind !== 'keys') return false;
  const cut = b.stops.at(-1)!.at;
  const near = (t: number) => b.stops.some((s) => Math.abs(s.at - t) < 1e-4);
  return a.stops.every((s) => s.at > cut || near(s.at)) && b.stops.every((s) => Math.abs(valueAt(a.stops, s.at) - Number(s.value)) < 1e-3);
}

/** Two films are one: the same elements with the same attributes, a string in either quotes. */
function same(shared: TsxTree, plain: TsxTree, what: string, cut: boolean) {
  const [a, b] = [every(written(shared)), every(plain.root)];
  assert.deepEqual(
    a.map((e) => e.id),
    b.map((e) => e.id),
    what,
  );
  const names = new Set(cut ? named(shared).map((u) => `${u.id} ${u.attr}`) : []);
  for (const [k, { id, el }] of a.entries()) {
    const own = b[k]!.el.attrs;
    assert.deepEqual(Object.keys(el.attrs).sort(), Object.keys(own).sort(), `${what}: ${id}`);
    for (const [attr, src] of Object.entries(el.attrs)) {
      if (src.replaceAll("'", '"') === own[attr]!.replaceAll("'", '"') || (names.has(`${id} ${attr}`) && playsAlike(src, own[attr]!))) continue;
      assert.equal(src, own[attr], `${what}: ${id} ${attr}`);
    }
  }
}

const taken: Record<string, number> = { move: 0, trim: 0, split: 0, freeze: 0, speed: 0, value: 0, keys: 0, 'key moved': 0, own: 0, removed: 0 };

function walk(seed: number) {
  let s = seed >>> 0;
  const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const pick = <T>(from: readonly T[]) => from[Math.floor(r() * from.length)]!;
  let shared = parseTsx(SOURCE);
  let plain: TsxTree = { ...shared, root: written(shared) };

  for (let k = 0; k < STEPS; k++) {
    const kind = pick(Object.keys(taken));
    const uses = named(shared);
    if (!uses.length) break;
    const use = pick(uses);
    const id = pick([use.id, use.id, pick(every(shared.root).slice(1)).id]);
    const by = pick([-2, -1, -0.5, 0.5, 1, 2.5]);
    /** The same edit of one element in each file. */
    const both = (edit: (t: TsxTree) => Result): [Result, Result] => [edit(shared), edit(plain)];
    /** A value saved on one attribute naming the const, and on each attribute that named it. */
    const toAll = (edit: (t: TsxTree, u: Named) => Result): [Result, Result] => {
      let out: Result = { ok: true, tree: plain };
      for (const u of uses.filter((u) => u.name === use.name)) if (out.ok) out = edit(out.tree, u);
      return [edit(shared, use), out];
    };
    const set = (src: string | null) => (t: TsxTree, u: Named) => setAttr(t, u.id, u.attr, src);
    const freeze = (t: TsxTree): Result => {
      const f = freezeFrame(t, id, at, 1);
      return 'why' in f ? { ok: false, why: f.why } : { ok: true, tree: f.tree };
    };
    const at = Math.round(r() * 300) / 30;
    const keys = sharedValues(shared).get(use.name)!;
    const times = 'value' in keys ? [...keys.value.matchAll(/at: (-?[\d.]+)/g)].map((m) => Number(m[1])) : [];
    if (kind === 'key moved' && !times.length) continue;
    const [a, b] = {
      move: () => both((t) => timeEdit(t, { edit: 'move', elements: [id], by })),
      trim: () => {
        const edge = pick(['head', 'tail'] as const);
        return both((t) => timeEdit(t, { edit: 'trim', elements: [id], edge, by }));
      },
      split: () => both((t) => timeEdit(t, { edit: 'split', element: id, at })),
      freeze: () => both(freeze),
      speed: () => {
        const speed = pick([0.5, 1.5, 2]);
        return both((t) => setSpeed(t, id, speed));
      },
      value: () => toAll(set(`{${pick([0.25, 0.75, 40])}}`)),
      keys: () => toAll(set(`{[{ at: ${pick([0, 0.5])}, value: ${pick([0, 5])} }, { at: 2, value: 1 }]}`)),
      'key moved': () => {
        const [time, move] = [pick(times), pick([0.25, -0.25])];
        return toAll((t, u) => timeEdit(t, { edit: 'keys', element: u.id, attr: u.attr, at: [time], move }));
      },
      own: () => both((t) => set('{(t) => t / 2}')(t, use)),
      removed: () => both((t) => set(null)(t, use)),
    }[kind]!();
    const what = `seed ${seed} step ${k}: ${kind} ${id} ${JSON.stringify(use)} by ${by} at ${at}`;
    assert.equal(a.ok, b.ok, `${what}: ${a.ok ? '' : a.why} / ${b.ok ? '' : b.why}`);
    if (!a.ok || !b.ok) continue;
    taken[kind]!++;
    const cut = kind === 'split' || kind === 'freeze';
    same(a.tree, b.tree, what, cut);
    const text = printTree(a.tree);
    shared = parseTsx(text);
    same(shared, { ...shared, root: written(a.tree) }, `${what}: read again\n${text}`, false);
    assert.match(text, /\/\/ the entrance/, what);
    plain = cut ? { ...shared, root: written(shared) } : b.tree;
  }
}

test('a file with shared values and the same file with them written out stay one film under random edits', () => {
  for (const seed of SEEDS) walk(seed);
  console.log(`shared values monkey, ${SEEDS.length} seeds, edits taken: ${JSON.stringify(taken)}`);
  const missed = Object.keys(taken).filter((k) => !taken[k]);
  if (!process.env.SEED) assert.deepEqual(missed, [], 'every kind of edit was taken');
});
