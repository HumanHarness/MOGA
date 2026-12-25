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
import { printTree, synced, type TsxTree } from '../core/tsx-tree.ts';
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
  // what the file says: the oracle does not work out the shared values (test/tsx-shared.test.ts tests those)
  const got = answer((t) => synced(treeOf(t)), text);
  assert.deepEqual(got, want, where);
  // attributes in the order written: the printer and the Studio's rows follow it
  assert.equal(JSON.stringify(got), JSON.stringify(want), `${where}: in the order written`);
  if ('tree' in want) {
    assert.equal(printOf(want.tree), printTree(want.tree), `${where}: printed`);
    assert.deepEqual(checkOf(text), [], `${where}: checked`);
  } else assert.deepEqual(checkOf(text), [want.error], `${where}: checked`);
}

/** A small film as the printer writes it. */
const film = printOf(treeOf(`export default (<Composition id="t" width={10} height={10} fps={30} duration={1} />);`));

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

test('strings standing alone at the top of a file are kept, in place and as written', () => {
  const kept: [string, string[]][] = [
    ["'use client';\n\n", ["'use client';"]],
    ["'use client';\n\n'use strict';\n\n\"third\";\n\n", ["'use client';", "'use strict';", '"third";']],
    ["// a note\n'use client';\n\n", ["'use client';"]],
    ['"use client";\n\n', ['"use client";']],
    ["'use client'\n\n", ["'use client'"]],
    ["'it\\'s \\u0041 \\n';\n\n", ["'it\\'s \\u0041 \\n';"]],
    ["'use client';\n\nconst a = 1;\n\n", ["'use client';", 'const a = 1;']],
  ];
  for (const [top, srcs] of kept) {
    same(top + film, top);
    const tree = treeOf(top + film);
    assert.deepEqual(
      tree.tops.map((t) => [t.id, t.src]),
      srcs.map((s, i) => [`stmt:${i + 1}`, s]),
    );
    assert.equal(printOf(tree), top + film);
  }
  // nothing else in the file
  same("'use client';\n", 'alone');
  assert.equal(printOf(treeOf("'use client';\n")), "'use client';\n");
  // spacing is the printer's: the strings are still there, and stay put from then on
  for (const top of ["\n\n  'use client';\n", "/* a\n * b */ 'use client'; // c\n'x'\n"]) {
    same(top + film, top);
    const once = printOf(treeOf(top + film));
    assert.match(once, /'use client';/);
    assert.equal(printOf(treeOf(once)), once);
  }
});

test('strings that lead a file stay above its imports, and one written after an import stays after it', () => {
  const bars = "import Bars from './bars.tsx';";
  const dots = "import Dots from './dots.tsx';";
  const kept = [
    `'use client';\n\n${bars}\n\n`,
    `// why\n'use client';\n\n// and this\n"use strict";\n\n// the bars\n${bars}\n${dots}\n\nconst a = 1;\n\n`,
    `'use client' /* a * b */ // c\n;\n\n${bars}\n\n`,
    `'it\\'s \\\\';\n\n${bars}\n\n`,
    // a file saved in the old order
    `${bars}\n\n'use client';\n\n`,
    `'use client';\n\n${bars}\n\n'use client';\n\n`,
  ];
  for (const top of kept) {
    same(top + film, top);
    assert.equal(printOf(treeOf(top + film)), top + film);
  }
  // only strings that lead: not an expression that starts with one, nor a string after another statement
  const moved: [string, string][] = [
    [`'a'.length;\n${bars}\n`, `${bars}\n\n'a'.length;\n\n`],
    [`'a' /* b */ + 1 /* c */;\n${bars}\n`, `${bars}\n\n'a' /* b */ + 1 /* c */;\n\n`],
    [`('a');\n${bars}\n`, `${bars}\n\n('a');\n\n`],
    [`const a = 1;\n'b';\n${bars}\n`, `${bars}\n\nconst a = 1;\n\n'b';\n\n`],
  ];
  for (const [top, want] of moved) {
    same(top + film, top);
    assert.equal(printOf(treeOf(top + film)), want + film);
  }
  // an import an edit adds goes below them
  const tree = treeOf(kept[0]! + film);
  const more = { ...tree, tops: [...tree.tops, { id: 'import:./dots.tsx', src: dots }] };
  assert.equal(printOf(more), `'use client';\n\n${bars}\n${dots}\n\n` + film);
  assert.equal(printTree(more), printOf(more));
});

test('a string standing alone in a component’s body is not the format, as any statement there but `const`', () => {
  const el = film.replace(/^export default \(|\);\n$/g, '');
  for (const text of [
    `export default function Film() {\n  'use strict';\n  return (${el});\n}\n`,
    `export default () => {\n  'use strict';\n  const a = 1;\n  return (${el});\n};\n`,
  ]) {
    same(text, text);
    assert.throws(() => treeOf(text), /a component is `const` lines and one return of an element/);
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
