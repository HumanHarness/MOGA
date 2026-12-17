// A TSX file as live sync's tree (core/tsx-tree.ts, ops/tsx-parse.ts; docs/decisions/tsx-format.md#recommend): what
// the recommended way of syncing TSX rests on. Every TSX file of the engine's format in the repository: its tree printed
// and read again is the same tree (nothing lost), printing is the same bytes every time, and a file written any other
// way reads to the tree of its canonical bytes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseTsx, tsxLines, TsxError } from '../ops/tsx-parse.ts';
import { canonValue, formatOf, printTree, type TsxTree } from '../core/tsx-tree.ts';
import { diff, applyAll, parseFile, formatFile } from '../core/sync-patch.ts';

const REPO = path.resolve(import.meta.dirname, '..');
/** The engine's own format: its fixtures, the converted sample project and its shape library. */
export function engineTsx(): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.tsx')) out.push(p);
    }
  };
  walk(path.join(REPO, 'engine/fixture'));
  walk(path.join(REPO, 'engine/library'));
  return out.sort();
}

test('every TSX file of the engine format: printed and read again, the same tree; printed twice, the same bytes', () => {
  const files = engineTsx();
  assert.ok(files.length >= 50, `found ${files.length}`);
  for (const f of files) {
    const t = parseTsx(fs.readFileSync(f, 'utf8'));
    const bytes = printTree(t);
    const again = parseTsx(bytes);
    assert.deepEqual(again, t, `${path.relative(REPO, f)}: the tree changed through printing`);
    assert.equal(printTree(again), bytes, `${path.relative(REPO, f)}: printing is not stable`);
  }
});

test('layout is not a change: the same file written two ways is one tree', () => {
  const a = `import Badge from './parts/badge.tsx';
export default (<Composition id="c" width={1280} height={720}><Badge id="a" size={[{ at: 0, value: 40 }, { at: 1.2, value: 100 },]} color="#fff" /></Composition>);`;
  const b = `import Badge from './parts/badge.tsx';

export default (
  <Composition
    height={720}
    id="c"
    width={1280}
  >
    <Badge
      color="#fff"
      id="a"
      size={[
        { at: 0, value: 40 },
        { at: 1.2, value: 100 },
      ]}
    />
  </Composition>
);
`;
  assert.deepEqual(parseTsx(a), parseTsx(b));
  assert.equal(printTree(parseTsx(a)), printTree(parseTsx(b)));
});

test('comments stay with the element below them, and between children and at the end', () => {
  const src = `// the film
import Badge from './b.tsx';

export default (
  // the root
  <Composition id="c">
    {/* the keyed one */}
    <Badge id="a" />
    {/* last words */}
  </Composition>
);
`;
  const t = parseTsx(src);
  assert.deepEqual(t.tops[0]!.lead, ['the film']);
  assert.deepEqual(t.root[0]!.lead, ['the root']);
  assert.deepEqual(t.root[0]!.children[0]!.lead, ['the keyed one']);
  assert.deepEqual(t.root[0]!.tail, ['last words']);
  assert.deepEqual(parseTsx(printTree(t)), t);
});

test('an element with no id is given one, the same on every copy', () => {
  const t = parseTsx(`export default (<Group id="g"><Rect /><Rect /><Rect id="rect-2" /></Group>);`);
  assert.deepEqual(
    t.root[0]!.children.map((c) => c.id),
    ['rect', 'rect-3', 'rect-2'],
  );
});

test('what is not the format is refused with a code', () => {
  const bad: [string, string][] = [
    [`export default (<Group id="g"><Rect id="a" /><Rect id="a" /></Group>);`, 'duplicate-id'],
    [`export default (<Group id="g">{shown && <Rect id="r" />}</Group>);`, 'unsupported-child'],
    [`export default (<Group id="g">{items.map((i) => <Rect id={i} />)}</Group>);`, 'bad-id'],
    [`export default (<Group id="g" {...props} />);`, 'unsupported-syntax'],
    [`export default (<Group id="g">hello</Group>);`, 'unsupported-child'],
    [`export default (<Group id="g"`, 'syntax'],
  ];
  for (const [src, code] of bad)
    assert.throws(
      () => parseTsx(src),
      (e: unknown) => e instanceof TsxError && e.code === code,
      src,
    );
});

test('a list drawn item by item reads as its one element under a map node, and prints back the same', () => {
  const src = `export default () => (
  <Column id="list">
    {items.map((item, i) => (
      <Text id="row" text={item} />
    ))}
  </Column>
);
`;
  const tree = parseTsx(src);
  const map = tree.root[0]!.children[0]!;
  assert.equal(map.tag, '{map}');
  assert.deepEqual(map.attrs, { list: 'items', params: 'item, i' });
  assert.equal(map.children[0]!.id, 'row');
  assert.equal(printTree(tree), src);
});

test("a composition's TSX is read as its tree by live sync, and a file that does not parse as its text", () => {
  const ok = parseFile('compositions/a.tsx', `export default (<Composition id="a" />);`);
  assert.equal((ok as TsxTree).$tsx, 1);
  assert.equal(parseFile('compositions/a.tsx', `export default (<Composition id="a"`), `export default (<Composition id="a"`);
  assert.equal(formatFile('compositions/a.tsx', ok), `export default (\n  <Composition id="a" />\n);\n`);
});

test('two copies changing different attributes of one element on one line: both kept', () => {
  const base = parseTsx(`export default (<Composition id="c"><Badge id="a" x={1} color="#000" /></Composition>);`);
  const a = parseTsx(`export default (<Composition id="c"><Badge id="a" x={1} color="#f00" /></Composition>);`);
  const b = parseTsx(`export default (<Composition id="c"><Badge id="a" x={2} color="#000" /></Composition>);`);
  const files = { f: structuredClone(base) as unknown };
  applyAll(files, diff('f', base, a));
  applyAll(files, diff('f', base, b));
  assert.deepEqual((files.f as TsxTree).root[0]!.children[0]!.attrs, { x: '{2}', color: '"#f00"' });
});

test('an element added on two copies with one id: the later one goes in beside it under a free id', () => {
  const F = 'compositions/a.tsx';
  const base = parseTsx(`export default (<Composition id="c"><Rect id="a" /></Composition>);`);
  const room = parseTsx(`export default (<Composition id="c"><Rect id="a" /><Text id="title" text="room" /></Composition>);`);
  const mine = parseTsx(`export default (<Composition id="c"><Rect id="a" /><Text id="title" text="mine" /></Composition>);`);
  const files = { [F]: structuredClone(room) as unknown };
  const changes = diff(F, base, mine);
  assert.ok(changes.every((c) => 'add' in c && c.add));
  applyAll(files, changes);
  // the same change again (a resend) changes nothing more
  applyAll(files, changes);
  assert.deepEqual(
    (files[F] as TsxTree).root[0]!.children.map((c) => `${c.id}:${c.attrs.text ?? ''}`),
    ['a:', 'title:"room"', 'title-2:"mine"'],
  );
});

test('a value is said canonically: spacing inside brackets and trailing commas are not a change', () => {
  assert.equal(canonValue(`{[\n  { at: 0, value: 40 },\n  { at: 1.2, value: 100 },\n]}`), `{[{at: 0, value: 40}, {at: 1.2, value: 100}]}`);
  assert.equal(canonValue(`{(t) =>   70 + 15 * sin( t * 3 )}`), `{(t) => 70 + 15 * sin(t * 3)}`);
  assert.equal(canonValue(`"a  b , c"`), `"a  b , c"`);
});

test("a list's template with a comment above it, or left two by a merge, prints as a file that reads back the same", () => {
  const src = `export default () => (\n  <Column id="list">\n    {items.map((item, i) => (\n      <Row id="row" />\n    ))}\n  </Column>\n);\n`;
  const t = parseTsx(src);
  const map = t.root[0]!.children[0]!;
  map.children[0]!.lead = ['a note'];
  const one = printTree(t);
  assert.equal(printTree(parseTsx(one)), one);
  assert.deepEqual(parseTsx(one).root[0]!.children[0]!.children[0]!.lead, ['a note']);
  map.children.push({ id: 'other', tag: 'Text', attrs: {}, children: [] });
  const two = printTree(t);
  assert.equal(printTree(parseTsx(two)), two);
  assert.deepEqual(
    parseTsx(two).root[0]!.children[0]!.children.map((c) => c.id),
    ['row', 'other'],
  );
});

test('a function component with const lines, a template d and a conditional colour reads back the same', () => {
  const src = [
    'export default function Arrow() {',
    '  // how long it is',
    '  const len = hypot(tx, ty);',
    '  const head = len > 40 ? 12 : 6;',
    '  return <Path id="p" d={`M0,0 Q${cx},${cy} ${tx},${ty}`} fill={level === "error" ? "#e53935" : accent} w={head} />;',
    '}',
    '',
  ].join('\n');
  const t = parseTsx(src);
  assert.equal(t.name, 'Arrow');
  assert.deepEqual(t.lets, ['// how long it is', 'const len = hypot(tx, ty);', 'const head = len > 40 ? 12 : 6;']);
  const p = printTree(t);
  assert.equal(printTree(parseTsx(p)), p);
  assert.match(p, /d=\{`M0,0 Q\$\{cx\},\$\{cy\} \$\{tx\},\$\{ty\}`\}/);
  // an arrow with a body keeps its lines too
  const arrow = printTree(parseTsx('export default () => {\n  const a = 1;\n  return <Rect id="r" w={a} />;\n};\n'));
  assert.equal(printTree(parseTsx(arrow)), arrow);
  assert.match(arrow, /^export default \(\) => \{\n {2}const a = 1;\n {2}return \(/);
});

test("a composition's format is read from its root's attributes as written", () => {
  const root = (attrs: Record<string, string>) => ({
    $tsx: 1 as const,
    tops: [],
    form: 'value' as const,
    root: [{ id: 'a', tag: 'Composition', attrs, children: [] }],
  });
  assert.deepEqual(formatOf(root({ width: '{1920}', height: '{1080}', fps: '{29.97}', duration: '{4.5}' })), {
    width: 1920,
    height: 1080,
    fps: 29.97,
    duration: 4.5,
  });
  assert.equal(formatOf(root({ duration: '{len * 2}' }))?.duration, 0);
  assert.equal(formatOf({ $tsx: 1, tops: [], form: 'value', root: [] }), null);
});

test('tsxLines: every element of the tree, by its path, with the lines that write it and each attribute', () => {
  for (const f of engineTsx()) {
    const text = fs.readFileSync(f, 'utf8');
    const t = parseTsx(text);
    const paths: string[][] = [];
    const walk = (e: TsxTree['root'][number], p: string[]) => {
      paths.push([...p, e.id]);
      for (const c of e.children) walk(c, [...p, e.id]);
    };
    for (const r of t.root) walk(r, []);
    const ls = tsxLines(text);
    assert.deepEqual(
      ls.map((l) => l.path),
      paths,
      f,
    );
    const n = text.split('\n').length;
    for (const l of ls) {
      assert.ok(1 <= l.from && l.from <= l.to && l.to <= n, `${f} ${l.path.join('/')}`);
      for (const [a, [x, y]] of Object.entries(l.attrs)) assert.ok(l.from <= x && x <= y && y <= l.to, `${f} ${l.path.join('/')} ${a}`);
    }
  }
  const text = 'export default (\n  <Composition id="c">\n    <Layer\n      id="l"\n      opacity={0.5}\n    />\n  </Composition>\n);\n';
  assert.deepEqual(tsxLines(text), [
    { path: ['c'], tag: 'Composition', from: 2, to: 7, bytes: [text.indexOf('<Composition'), text.indexOf('</Composition>') + 14], attrs: { id: [2, 2] } },
    { path: ['c', 'l'], tag: 'Layer', from: 3, to: 6, bytes: [text.indexOf('<Layer'), text.indexOf('/>') + 2], attrs: { id: [4, 4], opacity: [5, 5] } },
  ]);
  assert.throws(() => tsxLines('export default 3;'), TsxError);
});
