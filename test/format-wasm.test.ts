// The engine's reading of the TSX format (engine/format as Wasm, ops/tsx-parse.ts) answers what oxc's ESTree read in
// TypeScript answered before it (test/oxc-tsx-oracle.ts), and prints what core/tsx-tree.ts prints: the same tree for
// every TSX file in the repo and for the same files broken in many small ways, the same error (code, message, place)
// where one is not the format, and the same bytes printed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { checkTsx as checkOf, parseTsx as treeOf, printTsx as printOf, TsxError } from '../ops/tsx-parse.ts';
import { printTree, type TsxTree } from '../core/tsx-tree.ts';
import { oxcParseTsx as parseTsx } from './oxc-tsx-oracle.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const files = execFileSync('git', ['ls-files', '*.tsx'], { cwd: REPO, encoding: 'utf8' })
  .split('\n')
  .filter((f) => f && !/^(studio|web|site)\//.test(f));

type Answer = { tree: TsxTree } | { error: { code: string; message: string; at: number } };
const answer = (read: (text: string) => TsxTree, text: string): Answer => {
  try {
    return { tree: read(text) };
  } catch (e) {
    if (!(e instanceof TsxError)) throw e;
    return { error: { code: e.code, message: e.message, at: e.at } };
  }
};

function same(text: string, where: string) {
  const want = answer(parseTsx, text);
  const got = answer(treeOf, text);
  assert.deepEqual(got, want, where);
  // attributes in the order written: the printer and the Studio's rows follow it
  assert.equal(JSON.stringify(got), JSON.stringify(want), `${where}: in the order written`);
  if ('tree' in want) {
    assert.equal(printOf(want.tree), printTree(want.tree), `${where}: printed`);
    assert.deepEqual(checkOf(text), [], `${where}: checked`);
  } else assert.deepEqual(checkOf(text), [want.error], `${where}: checked`);
}

test('every TSX file in the repo reads to the same tree and prints to the same bytes', () => {
  assert.ok(files.length > 100, `${files.length} files`);
  for (const f of files) same(fs.readFileSync(path.join(REPO, f), 'utf8'), f);
});

test('the same files broken in small ways give the same tree or the same error', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const bits = [
    ' ',
    '\n',
    '{/* note */}',
    '// c\n',
    ',',
    '(',
    ')',
    '{',
    '}',
    '"',
    '<',
    '/>',
    'x',
    '/* a\n * b */',
    '{list.map((it, i) => <Rect id="r" w={i} />)}',
    'é',
    '中文',
    '😀',
  ];
  for (let k = 0; k < 600; k++) {
    const f = files[Math.floor(rnd() * files.length)]!;
    let text = fs.readFileSync(path.join(REPO, f), 'utf8');
    for (let j = 0, n = 1 + Math.floor(rnd() * 3); j < n; j++) {
      const at = Math.floor(rnd() * text.length);
      text =
        rnd() < 0.4
          ? text.slice(0, at) + text.slice(at + 1 + Math.floor(rnd() * 3))
          : text.slice(0, at) + bits[Math.floor(rnd() * bits.length)] + text.slice(at);
    }
    same(text, `${f} broken (${k})`);
  }
});

test("a copy's own keys ($born) are ignored by print, and a tree that is not one is refused", () => {
  const tree = parseTsx(fs.readFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), 'utf8'));
  assert.equal(printOf({ ...tree, $born: 3 } as TsxTree), printTree(tree));
  assert.throws(() => printOf({ nope: 1 } as unknown as TsxTree), /not a TSX tree/);
});

test('a file read again is answered from the first read, as a tree of its own each time', () => {
  // long enough to be kept (a few ms to read)
  const rects = Array.from({ length: 4000 }, (_, i) => `    <Rect id="r${i}" x={${i}} />\n`).join('');
  const text = `export default (\n  <Composition id="c" width={64} height={36} fps={30} duration={1}>\n    <Rect id="r" x={1} />\n${rects}  </Composition>\n);\n`;
  assert.ok(text.length > 64 * 1024);
  const first = treeOf(text);
  first.root[0]!.children[0]!.attrs.x = '{999}';
  // the same text as another string: a tree equal to the first as read, not as changed
  const again = treeOf((' ' + text).slice(1));
  assert.equal(again.root[0]!.children[0]!.attrs.x, '{1}');
  assert.notEqual(again, first);
  const broken = text.replace('/>', '>');
  const why = (t: string) => {
    try {
      treeOf(t);
    } catch (e) {
      return e instanceof TsxError ? `${e.code} ${e.at}` : String(e);
    }
    return 'read';
  };
  assert.notEqual(why(broken), 'read');
  assert.equal(why(broken), why((' ' + broken).slice(1)), 'a file that is not the format throws the same both times');
});
