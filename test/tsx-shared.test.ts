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
import { savePreset } from '../ops/tsx-presets.ts';
import { tsxPreview } from '../ops/engine-preview.ts';
import type { Tune } from '../ops/engine-render.ts';
import { applyAll, diff, parseFile } from '../core/sync-patch.ts';
import { resolvedSource, sharedValues } from '../core/tsx-shared.ts';
import type { TsxTree } from '../core/tsx-tree.ts';
import { compile, initSync } from '../engine/format/dist/full/moga_format.js';
import bytes from '../engine/format/dist/full/moga_format_bytes.js';

initSync({ module: Buffer.from(bytes, 'base64') });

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
/** The value of the shared const `name` (canonical, as an attribute holding it is written). */
const shared = (tree: TsxTree, name = 'fade') => {
  const v = sharedValues(tree).get(name);
  return v && 'value' in v ? v.value : v;
};
const el = (tree: TsxTree, id: string) => tree.root[0]!.children.find((c) => c.id === id)!;
const keysOf = (tree: TsxTree, id: string, attr = 'opacity') => literalKeys(resolvedSource(tree, el(tree, id).attrs[attr])!)?.map((k) => [k.at, k.value]);

test('saving keys on an element that names a shared const writes the const, so every element sharing it changes', () => {
  const tree = ok(setAttr(parseTsx(TWO), 'a', 'opacity', '{[{ at: 0, value: 0 }, { at: 1, value: 0.5 }]}'));
  assert.equal(el(tree, 'a').attrs.opacity, '{fade}');
  assert.equal(el(tree, 'b').attrs.opacity, '{fade}');
  assert.equal(shared(tree), '[{at: 0, value: 0}, {at: 1, value: 0.5}]');
  // a formula is that element's own: it leaves the const as it was
  const own = ok(setAttr(parseTsx(TWO), 'a', 'opacity', '{(t) => t / 2}'));
  assert.equal(el(own, 'a').attrs.opacity, '{(t) => t / 2}');
  assert.equal(shared(own), '[{at: 0, value: 0}, {at: 2, value: 1}]');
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
  assert.equal(shared(tree), '0.1');
});

/** A clip naming the shared keys beside another element naming them, both starting at 1 s for 4 s. */
const CLIPS = film(`    <Video id="clip" src="media/a.mp4" start={1} duration={4} opacity={fade} />
    <Rect id="b" w={40} h={40} fill="#fff" opacity={fade} />`);
const untouched = (tree: TsxTree) => {
  assert.equal(el(tree, 'b').attrs.opacity, '{fade}');
  assert.equal(shared(tree), '[{at: 0, value: 0}, {at: 2, value: 1}]');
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

test('a const declaring other names, a type or a comment in its value is no shared value: saving says why, and nothing is rewritten', () => {
  for (const [head, why] of [
    ['const fade = [{ at: 0, value: 0 }, { at: 2, value: 1 }], other = 2;', /other names/],
    ['const fade: unknown[] = [{ at: 0, value: 0 }, { at: 2, value: 1 }];', /a type/],
    ['const fade = [{ at: 0, value: 0 } /* in */, { at: 2, value: 1 }];', /a comment/],
  ] as const) {
    const src = TWO.replace(FADE, head);
    const r = setAttr(parseTsx(src), 'a', 'opacity', '{[{ at: 0, value: 1 }]}');
    assert.ok(!r.ok && why.test(r.why), head);
    const layer = src.replace(
      '<Rect id="a" w={40} h={40} fill="#fff" opacity={fade} />',
      '<Layer id="a" start={0} duration={4} opacity={fade}><Rect id="r" w={4} h={4} fill="#fff" /><Draw id="draw" in={[ref("r")]} /><Output id="out" in={ref("draw")} /></Layer>',
    );
    const split = ok(timeEdit(parseTsx(layer), { edit: 'split', element: 'a', at: 1 }));
    assert.equal(split.tops.find((t) => t.src.includes('fade'))!.src.trim(), head);
  }
});

test('keys written over several lines with a trailing comma move with a trim, a held frame, a speed, a split and a key edit', () => {
  for (const eol of ['\n', '\r\n']) {
    const multi = CLIPS.replace(FADE, ['const fade = [', '  { at: 0, value: 0 },', '  { at: 2, value: 1 },', '];'].join(eol));
    const want = [
      [-1, 0],
      [1, 1],
    ];
    assert.deepEqual(keysOf(ok(timeEdit(parseTsx(multi), { edit: 'trim', elements: ['clip'], edge: 'head', by: 1 })), 'clip'), want);
    const held = freezeFrame(parseTsx(multi), 'clip', 2, 1);
    if ('why' in held) throw new Error(held.why);
    assert.deepEqual(keysOf(held.tree, held.element), want);
    assert.deepEqual(keysOf(ok(setSpeed(parseTsx(multi), 'clip', 2)), 'clip'), [
      [0, 0],
      [1, 1],
    ]);
    const layer = multi.replace(
      '<Video id="clip" src="media/a.mp4" start={1} duration={4} opacity={fade} />',
      '<Layer id="clip" start={1} duration={4} opacity={fade}><Rect id="r" w={4} h={4} fill="#fff" /><Draw id="draw" in={[ref("r")]} /><Output id="out" in={ref("draw")} /></Layer>',
    );
    const split = ok(timeEdit(parseTsx(layer), { edit: 'split', element: 'clip', at: 2 }));
    const second = split.root[0]!.children.find((c) => c.id !== 'clip' && c.id !== 'b')!;
    assert.deepEqual(keysOf(split, second.id), [
      [0, 0.5],
      [1, 1],
    ]);
    const moved = ok(timeEdit(parseTsx(multi), { edit: 'keys', element: 'b', attr: 'opacity', at: [2], move: -1 }));
    assert.deepEqual(keysOf(moved, 'clip'), [
      [0, 0],
      [1, 1],
    ]);
  }
});

test('the editor and the engine agree on every form of const: a shared value, one refused with why, or none', () => {
  // [declaration, the name, what both sides make of it]
  const forms: [string, string, 'shared' | 'refused' | 'none'][] = [
    ['const 淡入 = [{ at: 0, value: 0 }, { at: 2, value: 1 }];', '淡入', 'shared'],
    ['const fade = ([{ at: 0, value: 0 }, { at: 2, value: 1 }]);', 'fade', 'shared'],
    ['const fade = /* in */ [{ at: 0, value: 0 }, { at: 2, value: 1 }];', 'fade', 'shared'],
    ['const fade = -1;', 'fade', 'shared'],
    ['const fade = +1;', 'fade', 'none'],
    ['const fade = [0, 2].map((t) => ({ at: t, value: t / 2 }));', 'fade', 'none'],
    ['const fade = 10 * 2;', 'fade', 'none'],
    ['const fade = [{ at: 0, value: 0 }, { at: 2, value: 1 }] as const;', 'fade', 'none'],
    ['const fade = [{ at: 0, value: 0 }, { at: 2, value: 1 }] // note\n  , other = 2;', 'fade', 'refused'],
    ['const fade = [/[,"]/, 1], z = 3;', 'fade', 'refused'],
  ];
  for (const [head, name, want] of forms) {
    const src = TWO.replace(FADE, head).replaceAll('{fade}', `{${name}}`);
    const v = sharedValues(parseTsx(src)).get(name);
    const editor = v === undefined ? 'none' : 'value' in v ? 'shared' : 'refused';
    const { diagnostics } = JSON.parse(compile('film.tsx', JSON.stringify({ 'film.tsx': src }))) as { diagnostics: { code: string }[] };
    // a value the engine reads may still be out of an attribute's range (-1 for an opacity): that is not the form
    const read = diagnostics.every((d) => d.code === 'out-of-range');
    const engine = diagnostics.some((d) => d.code === 'shared-form') ? 'refused' : read ? 'shared' : 'none';
    assert.deepEqual([editor, engine], [want, want], `${head}: ${JSON.stringify(diagnostics)}`);
    // saving a number never rewrites a const that is not a shared value
    const saved = setAttr(parseTsx(src), 'a', 'opacity', '{0.5}');
    if (want === 'none') assert.equal(ok(saved).tops.find((t) => t.src.includes(name))!.src, parseTsx(src).tops.find((t) => t.src.includes(name))!.src);
    if (want === 'shared') assert.equal(shared(ok(saved), name), '0.5');
  }
});

test("pasting into another file copies no const the copies already carry, and leaves the target's own as they were", async () => {
  const dir = tmpProject();
  const source = TWO.replace(FADE, `const brand = "#ff0000";\nconst step = [1, 2].map((x) => x * 2);\n${FADE}`).replace(
    'fill="#fff" opacity={fade}',
    'fill={brand} opacity={fade}',
  );
  fs.writeFileSync(path.join(dir, 'compositions/film.tsx'), source);
  const target = `const fade = 0.1;
export default (
  <Composition id="other" width={1280} height={720} fps={30} duration={6}>
    <Rect id="c" w={40} h={40} fill="#fff" opacity={fade} />
  </Composition>
);
`;
  fs.writeFileSync(path.join(dir, 'compositions/other.tsx'), target);
  const ctx = createContext(dir);
  await registry.run('paste_elements', { composition: 'other', from: 'film', elements: ['a'] }, ctx);
  await registry.run('paste_elements', { composition: 'other', from: 'film', elements: ['a'] }, ctx);
  const text = fs.readFileSync(path.join(dir, 'compositions/other.tsx'), 'utf8');
  const tree = parseTsx(text);
  // the target's const and the element naming it are as they were; the copies carry the colour and the keys
  assert.equal(shared(tree), '0.1');
  assert.equal(el(tree, 'c').attrs.opacity, '{fade}');
  assert.equal(text.match(/const fade/g)!.length, 1);
  assert.equal(text.match(/const brand/g), null);
  // a statement that is no shared value goes with the copies once
  assert.equal(text.match(/const step/g)!.length, 1);
  for (const c of tree.root[0]!.children.filter((x) => x.id !== 'c'))
    assert.deepEqual(
      [c.attrs.fill, keysOf(tree, c.id)],
      [
        '{"#ff0000"}',
        [
          [0, 0],
          [2, 1],
        ],
      ],
    );
});

test('a saved preset holds the shared keys its layer names, not the name of a const it does not carry', () => {
  const dir = tmpProject();
  const rel = 'compositions/film.tsx';
  fs.writeFileSync(
    path.join(dir, rel),
    film(
      '    <Layer id="look" start={0} duration={4}><Rect id="r" w={4} h={4} fill="#fff" opacity={fade} /><Draw id="draw" in={[ref("r")]} opacity={fade} /><Output id="out" in={ref("draw")} /></Layer>',
    ),
  );
  const { text } = savePreset(dir, rel, 'look', 'faded');
  assert.doesNotMatch(text, /\{fade\}/);
  assert.equal(text.match(/\{\[\{at: 0, value: 0\}, \{at: 2, value: 1\}\]\}/g)?.length, 2, text);
});

test('live sync reads a tree without the shared values the reader works out, so an older copy and a newer one agree', () => {
  const file = 'compositions/film.tsx';
  const read = (text: string) => parseFile(file, text) as TsxTree;
  // an older MOGA reads no `shared` at all
  const older = (text: string): TsxTree => {
    const t = read(text);
    return {
      ...t,
      tops: t.tops.map((top) => {
        const copy = { ...top };
        delete copy.shared;
        return copy;
      }),
    };
  };
  assert.ok(read(TWO).tops.every((t) => t.shared === undefined));
  // editing the const is one change, of its text
  const faster = TWO.replace('{ at: 2, value: 1 }', '{ at: 1, value: 1 }');
  const one = diff(file, read(TWO), read(faster));
  assert.equal(one.length, 1, JSON.stringify(one));
  assert.equal(one[0]!.path.at(-1), 'src', JSON.stringify(one));
  // a newer copy edits the const while an older one edits an element: both changes apply, none is dropped
  const moved = TWO.replace('<Rect id="b" w={40}', '<Rect id="b" x={12} w={40}');
  const changes = [...diff(file, read(TWO), read(faster)), ...diff(file, older(TWO), older(moved))];
  const files = { [file]: read(TWO) };
  const applied = applyAll(files, changes);
  assert.equal(applied.length, changes.length, JSON.stringify(changes));
  const merged = files[file] as TsxTree;
  assert.equal(el(merged, 'b').attrs.x, '{12}');
  assert.match(merged.tops.find((t) => t.src.includes('fade'))!.src, /at: 1, value: 1/);
});

test('a folder moved in time takes the shared keys of its own with it, as its own keys; a value not in time stays shared', () => {
  const src = `const ink = '#ff0000';\n${film(`    <Group id="folder" opacity={fade}>
      <Group id="inner" opacity={fade}>
        <Rect id="r" w={40} h={40} fill={ink} opacity={fade} start={0} duration={2} />
      </Group>
    </Group>
    <Rect id="b" w={40} h={40} fill={ink} opacity={fade} />`)}`;
  const tree = ok(timeEdit(parseTsx(src), { edit: 'move', elements: ['folder'], by: 1 }));
  const folder = el(tree, 'folder');
  for (const e of [folder, folder.children[0]!])
    assert.deepEqual(
      literalKeys(resolvedSource(tree, e.attrs.opacity)!)?.map((k) => [k.at, k.value]),
      [
        [1, 0],
        [3, 1],
      ],
      e.id,
    );
  // what plays at a start of its own has its keys on that clock
  const r = folder.children[0]!.children[0]!;
  assert.equal(r.attrs.start, '{1}');
  assert.equal(r.attrs.opacity, '{fade}');
  assert.equal(r.attrs.fill, '{ink}');
  untouched(tree);
});

test('the preview of a value being changed shows it on every element sharing it, as saving it does', () => {
  const dir = tmpProject();
  const rel = 'compositions/film.tsx';
  fs.writeFileSync(path.join(dir, rel), TWO);
  const drawn = (tune: Tune) => {
    const made = tsxPreview(dir, rel, parseTsx, tune);
    assert.ok('entry' in made);
    return parseTsx(made.files[made.entry]!);
  };
  for (const tree of [drawn({ a: { opacity: 0.25 } }), ok(setAttr(parseTsx(TWO), 'a', 'opacity', '{0.25}'))])
    for (const id of ['a', 'b']) assert.equal(resolvedSource(tree, el(tree, id).attrs.opacity), '{0.25}');
  // a key dragged reads the shared keys
  const key = drawn({ a: { opacity: { key: { at: 2, to: 1 } } } } as unknown as Tune);
  for (const id of ['a', 'b'])
    assert.deepEqual(keysOf(key, id), [
      [0, 0],
      [1, 1],
    ]);
});
