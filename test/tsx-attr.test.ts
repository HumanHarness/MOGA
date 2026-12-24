// set_tsx_attr (core/tsx-attr.ts, ops/tsx-nodes.ts writeTsxAttr): one attribute of any element, set or taken away,
// printed back to the file and read back the same; an element named by id or, where ids repeat, by its path; and every
// refusal leaving the file as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setAttr, findElement } from '../core/tsx-attr.ts';
import { readTsx, writeTsxAttr, writeTsxAttrs } from '../ops/tsx-nodes.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { sourceOf, valueOf } from '../core/tsx-values.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import type { TsxEl, TsxTree } from '../core/tsx-tree.ts';
import { random } from './monkey/project.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const SOURCE = fs.readFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), 'utf8');

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-tsx-attr-'));
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions/layers.tsx'), SOURCE);
  return dir;
}

test("a composition's, a layer's and a node's attribute are set, printed and read back the same", () => {
  const dir = project();
  const rel = 'compositions/layers.tsx';
  writeTsxAttr(dir, rel, 'layers', 'duration', '{ 4 }');
  writeTsxAttr(dir, rel, 'badge', 'x', '{400}');
  const w = writeTsxAttr(dir, rel, 'spark', 'fill', '"#ffffff"');
  const file = fs.readFileSync(path.join(dir, rel), 'utf8');
  assert.equal(file, w.text);
  assert.match(file, /<Composition id="layers"[^>]*duration=\{4\}/);
  assert.match(file, /<Layer id="badge".*x=\{400\}/);
  assert.match(file, /<Star id="spark"[^>]*fill="#ffffff"/);
  assert.deepEqual(readTsx(dir, rel).tree, w.tree);
});

test('null takes an attribute away', () => {
  const dir = project();
  const w = writeTsxAttr(dir, 'compositions/layers.tsx', 'bar', 'radius', null);
  assert.doesNotMatch(w.text, /<Rect id="bar"[^>]*radius=/);
});

test('an element is named by its id, or by its path where its id repeats', () => {
  const tree = parseTsx(SOURCE.replace('id="words"', 'id="bar"'));
  const twice = findElement(tree, 'bar');
  assert.ok('why' in twice && /layers\/badge\/bar.*layers\/title\/bar/.test(twice.why));
  const w = setAttr(tree, 'layers/title/bar', 'size', '{48}');
  assert.ok(w.ok);
  const title = w.tree.root[0]!.children.find((l) => l.id === 'title')!;
  assert.equal(title.children.find((c) => c.id === 'bar')!.attrs.size, '{48}');
});

test('an element is named by its path from under the root too, as timeline_rows names its rows', () => {
  const tree = parseTsx(SOURCE.replace('id="words"', 'id="bar"'));
  const at = findElement(tree, 'title/bar');
  assert.ok(!('why' in at) && at.path.join('/') === 'layers/title/bar');
  assert.ok('why' in findElement(tree, 'title/nothing'));
});

test('refused with why, the file left as it was', () => {
  const dir = project();
  const rel = 'compositions/layers.tsx';
  const file = path.join(dir, rel);
  const before = fs.readFileSync(file, 'utf8');
  assert.throws(() => writeTsxAttr(dir, rel, 'nope', 'x', '{1}'), /no element `nope`/);
  assert.throws(() => writeTsxAttr(dir, rel, 'bar', 'id', '"other"'), /rename/);
  assert.throws(() => writeTsxAttr(dir, rel, 'donut', 'in', '{[]}'), /wire of layer `badge`/);
  assert.throws(() => writeTsxAttr(dir, rel, 'bar', 'two words', '{1}'), /not an attribute's name/);
  assert.throws(() => writeTsxAttr(dir, rel, 'bar', 'radius', '12'), /neither/);
  assert.throws(() => writeTsxAttr(dir, rel, 'bar', 'stroke', null), /no `stroke` to take away/);
  assert.throws(() => writeTsxAttr(dir, '../x.tsx', 'bar', 'radius', '{1}'), /not a composition/);
  // printed but not the format: refused before it is written, not after
  assert.throws(() => writeTsxAttr(dir, rel, 'words', 'text', '"a "b" c"'));
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('words typed on the frame are written as JSX reads them and read back as typed', () => {
  const dir = project();
  const rel = 'compositions/layers.tsx';
  for (const words of ['plain words', 'a "b" c', 'C:\\new', 'R&amp;D & co', 'two\nlines', '让它动起来', "it's {x} </Text>"]) {
    writeTsxAttr(dir, rel, 'words', 'text', sourceOf({ kind: 'text', text: words }));
    const file = fs.readFileSync(path.join(dir, rel), 'utf8');
    const el = findElement(parseTsx(file), 'words');
    assert.ok('el' in el);
    assert.deepEqual(valueOf(el.el.attrs.text!), { kind: 'text', text: words }, JSON.stringify(words));
  }
  // a JSX string is read as written: no escapes
  assert.deepEqual(valueOf('"C:\\new"'), { kind: 'text', text: 'C:\\new' });
});

test('set_tsx_attrs: several layers moved in one write, or none when one is refused', () => {
  const dir = project();
  const rel = 'compositions/layers.tsx';
  const file = path.join(dir, rel);
  const w = writeTsxAttrs(dir, rel, [
    { element: 'badge', attr: 'y', value: '{380}' },
    { element: 'title', attr: 'y', value: '{380}' },
  ]);
  assert.equal(fs.readFileSync(file, 'utf8'), w.text);
  assert.match(w.text, /<Layer id="badge"[^\n]*y=\{380\}/);
  assert.match(w.text, /<Layer[\s\S]*id="title"[\s\S]*y=\{380\}/);
  const before = fs.readFileSync(file, 'utf8');
  assert.throws(
    () =>
      writeTsxAttrs(dir, rel, [
        { element: 'badge', attr: 'x', value: '{1}' },
        { element: 'nope', attr: 'x', value: '{1}' },
      ]),
    /nope\.x: .*no element `nope`/,
  );
  assert.throws(() => writeTsxAttrs(dir, rel, []), /at least one/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

// #1805: an attribute the tag does not take (words on a Rect, a text animator on an Ellipse) was written, and the file
// then failed to compile (unknown-prop). Now it is refused before anything is written, the file and its history as
// they were; one the tag takes is written as before.
test('set_tsx_attr and set_tsx_attrs refuse an attribute the tag does not take, before writing', async () => {
  const dir = project();
  const rel = 'compositions/layers.tsx';
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'attrs' }));
  const ctx = createContext(dir);
  try {
    const before = fs.readFileSync(path.join(dir, rel), 'utf8');
    await assert.rejects(registry.run('set_tsx_attr', { path: rel, element: 'bar', attr: 'text', value: '"words"' }, ctx), /bar\.text: .*has no/);
    await assert.rejects(
      registry.run(
        'set_tsx_attrs',
        {
          path: rel,
          sets: [
            { element: 'bar', attr: 'x', value: '{10}' },
            { element: 'bar', attr: 'unitMask', value: '{true}' },
          ],
        },
        ctx,
      ),
      /bar\.unitMask/,
    );
    assert.equal(fs.readFileSync(path.join(dir, rel), 'utf8'), before);
    await registry.run('set_tsx_attrs', { path: rel, sets: [{ element: 'words', attr: 'unitMask', value: '{true}' }] }, ctx);
    assert.match(fs.readFileSync(path.join(dir, rel), 'utf8'), /<Text id="words"[^>]*unitMask=\{true\}/);
  } finally {
    await ctx.renderer.close();
  }
});

test('findElement: every name finds what a walk of the tree finds, an edited tree is looked up afresh, and looking up every element walks the tree once', () => {
  const next = random(1834);
  let reads = 0;
  const grow = (depth: number): TsxEl[] =>
    Array.from({ length: depth ? 1 + Math.floor(next() * 4) : 0 }, () => {
      const children = grow(depth - 1);
      return {
        id: 'abcdef'[Math.floor(next() * 6)]! + (next() < 0.7 ? Math.floor(next() * 90) : ''),
        tag: 'Group',
        attrs: {},
        get children() {
          reads++;
          return children;
        },
      };
    });
  for (let run = 0; run < 40; run++) {
    const tree = { $tsx: 1, form: 'value', tops: [], root: [{ id: 'film', tag: 'Composition', attrs: {}, children: grow(4) }] } satisfies TsxTree;
    const all: { el: TsxEl; path: string[] }[] = [];
    const walk = (els: TsxEl[], up: string[]) => {
      for (const el of els) {
        all.push({ el, path: [...up, el.id] });
        walk(el.children, [...up, el.id]);
      }
    };
    walk(tree.root, []);
    reads = 0;
    for (const { el, path } of all)
      for (const name of [el.id, path.join('/'), path.slice(1).join('/')]) {
        const full = all.filter((e) => e.path.join('/') === name);
        const want = !name.includes('/') ? all.filter((e) => e.el.id === name) : full.length ? full : all.filter((e) => e.path.slice(1).join('/') === name);
        const got = findElement(tree, name);
        if (want.length === 1) assert.equal('el' in got && got.el, want[0]!.el, name);
        else assert.ok('why' in got, name);
      }
    assert.ok(reads <= all.length, `${all.length} elements, ${reads} reads`);
    const edited = { ...tree, root: [{ ...tree.root[0]!, children: [...tree.root[0]!.children, { id: 'new', tag: 'Rect', attrs: {}, children: [] }] }] };
    assert.ok('el' in findElement(edited, 'new'));
    assert.ok('why' in findElement(tree, 'new'));
  }
});
