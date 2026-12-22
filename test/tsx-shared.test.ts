// A file's shared values (core/tsx-shared.ts): a top-level const of keys that several elements name is one definition.
// Saving a value writes the const, as the preview shows; a key edit reads its keys; a split's second part, a packed
// layer and a copy pasted into another file write the keys out, so none of them restarts, loses or swaps a value.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { setAttr } from '../core/tsx-attr.ts';
import { timeEdit } from '../core/tsx-time.ts';
import { freezeFrame } from '../core/tsx-freeze.ts';
import { setSpeed } from '../core/tsx-speed.ts';
import { literalKeys } from '../core/tsx-values.ts';
import { resolvedSource, sharedValues } from '../core/tsx-shared.ts';
import type { TsxTree } from '../core/tsx-tree.ts';

const FADE = 'const fade = [{ at: 0, value: 0 }, { at: 2, value: 1 }];';
const film = (body: string) => `${FADE}
export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={6}>
${body}
  </Composition>
);
`;
const TWO = film(`    <Rect id="a" w={40} h={40} fill="#fff" opacity={fade} />
    <Rect id="b" w={40} h={40} fill="#fff" opacity={fade} />`);

const ok = (r: { ok: true; tree: TsxTree } | { ok: false; why: string }): TsxTree => {
  if (!r.ok) throw new Error(r.why);
  return r.tree;
};
const el = (tree: TsxTree, id: string) => tree.root[0]!.children.find((c) => c.id === id)!;
const keysOf = (tree: TsxTree, id: string, attr = 'opacity') => literalKeys(resolvedSource(tree, el(tree, id).attrs[attr])!)?.map((k) => [k.at, k.value]);

test('saving keys on an element that names a shared const writes the const, so every element sharing it changes', () => {
  const tree = ok(setAttr(parseTsx(TWO), 'a', 'opacity', '{[{ at: 0, value: 0 }, { at: 1, value: 0.5 }]}'));
  assert.equal(el(tree, 'a').attrs.opacity, '{fade}');
  assert.equal(el(tree, 'b').attrs.opacity, '{fade}');
  assert.equal(sharedValues(tree).get('fade')!.value, '[{at: 0, value: 0}, {at: 1, value: 0.5}]');
  // a formula is that element's own: it leaves the const as it was
  const own = ok(setAttr(parseTsx(TWO), 'a', 'opacity', '{(t) => t / 2}'));
  assert.equal(el(own, 'a').attrs.opacity, '{(t) => t / 2}');
  assert.equal(sharedValues(own).get('fade')!.value, '[{ at: 0, value: 0 }, { at: 2, value: 1 }]');
});

test('a keyframe edit reads the shared keys and writes them back into the const', async () => {
  const tree = ok(timeEdit(parseTsx(TWO), { edit: 'keys', element: 'b', attr: 'opacity', at: [2], move: -1 }));
  assert.deepEqual(keysOf(tree, 'a'), [
    [0, 0],
    [1, 1],
  ]);
  const dir = tmpProject();
  const file = path.join(dir, 'compositions/film.tsx');
  fs.writeFileSync(file, TWO);
  await registry.run('set_param', { composition: 'film', element: 'b', name: 'opacity', t: 1, value: 0.25 }, createContext(dir));
  const saved = parseTsx(fs.readFileSync(file, 'utf8'));
  assert.equal(el(saved, 'a').attrs.opacity, '{fade}');
  assert.deepEqual(keysOf(saved, 'a'), [
    [0, 0],
    [1, 0.25],
    [2, 1],
  ]);
});

test('a split layer goes on from the cut: its second part owns the shared keys, moved to its clock', () => {
  const src = film(`    <Layer id="card" start={0} duration={4} opacity={fade}>
      <Rect id="r" w={40} h={40} fill="#fff" />
      <Draw id="draw" in={[ref("r")]} /><Output id="out" in={ref("draw")} />
    </Layer>`);
  const tree = ok(timeEdit(parseTsx(src), { edit: 'split', element: 'card', at: 1 }));
  assert.equal(el(tree, 'card').attrs.opacity, '{fade}');
  assert.deepEqual(keysOf(tree, 'card-2'), [
    [0, 0.5],
    [1, 1],
  ]);
});

test("a layer pasted into another file takes the keys with it, never that file's const of the same name", async () => {
  const dir = tmpProject();
  fs.writeFileSync(path.join(dir, 'compositions/film.tsx'), TWO);
  fs.writeFileSync(
    path.join(dir, 'compositions/other.tsx'),
    `const fade = 0.1;
export default (
  <Composition id="other" width={1280} height={720} fps={30} duration={6}>
    <Rect id="c" w={40} h={40} fill="#fff" opacity={fade} />
  </Composition>
);
`,
  );
  const ctx = createContext(dir);
  await registry.run('paste_elements', { composition: 'other', from: 'film', elements: ['a'] }, ctx);
  const tree = parseTsx(fs.readFileSync(path.join(dir, 'compositions/other.tsx'), 'utf8'));
  const pasted = tree.root[0]!.children.find((c) => c.id !== 'c')!;
  assert.deepEqual(keysOf(tree, pasted.id), [
    [0, 0],
    [2, 1],
  ]);
  assert.equal(sharedValues(tree).get('fade')!.value, '0.1');
});

/** A clip naming the shared keys beside another element naming them, both starting at 1 s for 4 s. */
const CLIPS = film(`    <Video id="clip" src="media/a.mp4" start={1} duration={4} opacity={fade} />
    <Rect id="b" w={40} h={40} fill="#fff" opacity={fade} />`);
const untouched = (tree: TsxTree) => {
  assert.equal(el(tree, 'b').attrs.opacity, '{fade}');
  assert.equal(sharedValues(tree).get('fade')!.value, '[{ at: 0, value: 0 }, { at: 2, value: 1 }]');
};

test('a head trim keeps shared keys at their film time, as its own keys, and leaves the const alone', () => {
  const tree = ok(timeEdit(parseTsx(CLIPS), { edit: 'trim', elements: ['clip'], edge: 'head', by: 1 }));
  // the clip now starts at 2 s: the key at its 2 s (film 3 s) is at its 1 s
  assert.deepEqual(keysOf(tree, 'clip'), [
    [-1, 0],
    [1, 1],
  ]);
  untouched(tree);
});

test('a held frame goes on with the shared keys from where it was cut', () => {
  const r = freezeFrame(parseTsx(CLIPS), 'clip', 2, 1);
  if ('why' in r) throw new Error(r.why);
  assert.deepEqual(keysOf(r.tree, r.element), [
    [-1, 0],
    [1, 1],
  ]);
  untouched(r.tree);
});

test('a new speed draws the shared keys together for that clip alone', () => {
  const tree = ok(setSpeed(parseTsx(CLIPS), 'clip', 2));
  assert.deepEqual(keysOf(tree, 'clip'), [
    [0, 0],
    [1, 1],
  ]);
  untouched(tree);
});

test('a const declaring other names, or with a type, is no shared value: saving and splitting leave it whole', () => {
  for (const head of [
    'const fade = [{ at: 0, value: 0 }, { at: 2, value: 1 }], other = 2;',
    'const fade: unknown[] = [{ at: 0, value: 0 }, { at: 2, value: 1 }];',
  ]) {
    const src = TWO.replace(FADE, head);
    assert.equal(sharedValues(parseTsx(src)).size, 0, head);
    const saved = ok(setAttr(parseTsx(src), 'a', 'opacity', '{[{ at: 0, value: 1 }]}'));
    assert.equal(saved.tops.find((t) => t.src.includes('fade'))!.src.trim(), head);
    assert.equal(el(saved, 'b').attrs.opacity, '{fade}');
    const layer = src.replace(
      '<Rect id="a" w={40} h={40} fill="#fff" opacity={fade} />',
      '<Layer id="a" start={0} duration={4} opacity={fade}><Rect id="r" w={4} h={4} fill="#fff" /><Draw id="draw" in={[ref("r")]} /><Output id="out" in={ref("draw")} /></Layer>',
    );
    const split = ok(timeEdit(parseTsx(layer), { edit: 'split', element: 'a', at: 1 }));
    assert.equal(split.tops.find((t) => t.src.includes('fade'))!.src.trim(), head);
  }
});
