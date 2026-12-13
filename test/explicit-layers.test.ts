// Old files in the explicit form (engine/explicit.ts, docs/decisions/nodes.md TB2b): a group of shapes becomes a layer
// whose Draw lists what the group drew, in the same order, and whose Output shows it; a path operation's nested inputs
// are written above it and named in `in`; a group that is more than shapes stays. Over every TSX file of the engine's
// format, the layers made break no rule of a layer (core/node-edits.ts `broken`), and the file prints and reads back
// the same. That they draw the same frames is test/explicit-frames.test.ts, which needs the engine built.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseTsx } from '../ops/tsx-parse.ts';
import { printTree, type TsxEl } from '../core/tsx-tree.ts';
import { broken, refsOf, takesAny, takesIn } from '../core/node-edits.ts';
import { becomesLayer, explicitLayers } from '../engine/explicit.ts';

const REPO = path.resolve(import.meta.dirname, '..');
/** The engine's own format: its fixtures and its library (as test/tsx-tree.test.ts lists them). */
const engineTsx = () =>
  ['engine/fixture', 'engine/library'].flatMap((d) =>
    fs
      .readdirSync(path.join(REPO, d), { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.tsx'))
      .map((f) => path.join(REPO, d, f)),
  );

const file = (body: string) => `export default (\n  <Composition id="c" width={100} height={100} fps={30} duration={1}>\n${body}\n  </Composition>\n);\n`;
/** Every element, not looking inside a layer or a path operation (what is there is left as it is). */
const els = (es: TsxEl[]): TsxEl[] => es.flatMap((e) => [e, ...(e.tag === 'Layer' || (takesIn(e.tag) && !takesAny(e.tag)) ? [] : els(e.children))]);
const explicit = (src: string) => explicitLayers(parseTsx(file(src))).root[0]!.children;

test('a group of shapes becomes a layer: Draw lists its children in order, Output shows Draw, its own values kept', () => {
  const [l] = explicit('    <Group id="g" x={10} opacity={0.5}>\n      <Rect id="a" w={4} fill="#f00" />\n      <Text id="t" text="hi" />\n    </Group>');
  assert.equal(l!.tag, 'Layer');
  assert.deepEqual(l!.attrs, { x: '{10}', opacity: '{0.5}' });
  assert.deepEqual(
    l!.children.map((c) => [c.tag, c.id]),
    [
      ['Rect', 'a'],
      ['Text', 't'],
      ['Draw', 'g-draw'],
      ['Output', 'g-out'],
    ],
  );
  assert.deepEqual(refsOf(l!.children[2]!.attrs.in), ['a', 't']);
  assert.deepEqual(refsOf(l!.children[3]!.attrs.in), ['g-draw']);
  assert.deepEqual(broken(l!), []);
});

test("a path operation's nested inputs are written above it and named in its in, nested ones too", () => {
  const [l] = explicit(
    [
      '    <Group id="g">',
      '      <Subtract id="cut" fill="#000">',
      '        <Union id="u">',
      '          <Rect id="a" w={4} />',
      '          <Ellipse id="b" w={4} />',
      '        </Union>',
      '        <Rect id="hole" w={2} />',
      '      </Subtract>',
      '    </Group>',
    ].join('\n'),
  );
  assert.deepEqual(
    l!.children.map((c) => c.id),
    ['a', 'b', 'u', 'hole', 'cut', 'g-draw', 'g-out'],
  );
  const by = (id: string) => l!.children.find((c) => c.id === id)!;
  assert.deepEqual(refsOf(by('u').attrs.in), ['a', 'b']);
  assert.deepEqual(refsOf(by('cut').attrs.in), ['u', 'hole']);
  assert.deepEqual(refsOf(by('g-draw').attrs.in), ['cut']);
  assert.ok(l!.children.every((c) => !c.children.length));
  assert.deepEqual(broken(l!), []);
});

test('a copy or a layout names what it takes in `in`, in order, and may take text', () => {
  const [l] = explicit(
    '    <Group id="g">\n      <Row id="row" gap={8}>\n        <Rect id="a" w={4} fill="#f00" />\n        <Text id="t" text="hi" />\n      </Row>\n    </Group>',
  );
  assert.equal(l!.tag, 'Layer');
  assert.deepEqual(
    l!.children.map((c) => c.id),
    ['a', 't', 'row', 'g-draw', 'g-out'],
  );
  assert.deepEqual(refsOf(l!.children[2]!.attrs.in), ['a', 't']);
  assert.deepEqual(refsOf(l!.children[3]!.attrs.in), ['row']);
  assert.deepEqual(broken(l!), []);
  // a row outside a group: the groups of shapes it holds still become layers
  const [row] = explicit('    <Row id="r"><Group id="h"><Rect id="a" fill="#f00" /></Group></Row>');
  assert.equal(row!.children[0]!.tag, 'Layer');
});

test("a nested input with the id of one of the group's own nodes is given another; theirs never change", () => {
  const [l] = explicit(
    '    <Group id="g">\n      <Union id="u" fill="#000">\n        <Rect id="r" w={4} />\n      </Union>\n      <Rect id="r" w={9} fill="#fff" />\n    </Group>',
  );
  assert.deepEqual(
    l!.children.map((c) => c.id),
    ['r-2', 'u', 'r', 'g-draw', 'g-out'],
  );
  assert.deepEqual(refsOf(l!.children[1]!.attrs.in), ['r-2']);
  assert.deepEqual(refsOf(l!.children[3]!.attrs.in), ['u', 'r']);
  assert.deepEqual(broken(l!), []);
});

test('a group that is more than shapes stays a group', () => {
  for (const g of [
    '<Group id="g" start={1}><Rect id="a" fill="#f00" /></Group>',
    '<Group id="g" mask="alpha"><Rect id="m" /><Rect id="a" fill="#f00" /></Group>',
    '<Group id="g" clip w={10} h={10}><Rect id="a" fill="#f00" /></Group>',
    '<Group id="g"><Image id="i" src="a.png" /></Group>',
    '<Group id="g"><Group id="h"><Rect id="a" fill="#f00" /></Group></Group>',
    '<Group id="g"><Badge id="b" /></Group>',
    '<Group id="g"><Union id="u"><Text id="t" text="x" /></Union></Group>',
    '<Group id="g"><Morph id="m"><Rect id="a" /><Rect id="b" /><Rect id="c" /></Morph></Group>',
    '<Group id="g" />',
  ]) {
    const [e] = explicit(`    ${g}`);
    assert.equal(e!.tag, 'Group', g);
    assert.equal(e!.id, 'g');
  }
  // the inner group of shapes still becomes one
  const [outer] = explicit('    <Group id="g" start={1}><Group id="h"><Rect id="a" fill="#f00" /></Group></Group>');
  assert.equal(outer!.children[0]!.tag, 'Layer');
});

test('every TSX file of the engine format: its layers break no rule, no group of shapes is left, and it prints back the same', () => {
  let layers = 0;
  for (const f of engineTsx()) {
    const name = path.basename(f);
    const before = parseTsx(fs.readFileSync(f, 'utf8'));
    const t = explicitLayers(before);
    for (const e of els(t.root)) {
      assert.ok(!becomesLayer(e), `${name}: group ${e.id} is left`);
      if (e.tag !== 'Layer') continue;
      layers++;
      assert.deepEqual(broken(e), [], `${name}: layer ${e.id}`);
    }
    const bytes = printTree(t);
    assert.deepEqual(parseTsx(bytes), t, `${name}: the tree changed through printing`);
    assert.deepEqual(explicitLayers(t), t, `${name}: a second pass changed it`);
    assert.deepEqual(before, parseTsx(fs.readFileSync(f, 'utf8')), `${name}: the tree given was changed`);
  }
  assert.ok(layers >= 5, `${layers} layers`);
});
