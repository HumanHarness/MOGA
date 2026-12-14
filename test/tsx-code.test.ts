// The code panel's pure part (studio/features/tsx-code.ts, docs/decisions/nodes.md TB12): every line of every fixture
// coloured without losing a character, a press on any line of the layers fixture picking what that line writes and the
// pick then showing lines that hold it, and the lines a write changed found exactly (a monkey of random line edits).
// Seeded: SEED=7 replays one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tsxLines } from '../ops/tsx-parse.ts';
import { changedLines, flashFor, lineToPick, pickLines, tokens } from '../studio/features/tsx-code.ts';

const DIR = path.resolve(import.meta.dirname, '../engine/fixture/source');
const LAYERS = fs.readFileSync(path.join(DIR, 'layers.tsx'), 'utf8');

test('a line is coloured without losing a character: tags, attributes, strings, numbers, comments', () => {
  for (const f of fs.readdirSync(DIR).filter((f) => f.endsWith('.tsx')))
    for (const line of fs.readFileSync(path.join(DIR, f), 'utf8').split('\n'))
      assert.equal(
        tokens(line)
          .map((t) => t.text)
          .join(''),
        line,
        `${f}: ${line}`,
      );
  const t = tokens(`      <Rect id="bar" w={60} radius={30} fill="#2a3a6a" param:speed={2} /> // the bar`);
  const of = (kind: string) => t.filter((x) => x.kind === kind).map((x) => x.text.trim());
  assert.deepEqual(of('tag'), ['Rect']);
  assert.deepEqual(of('attr'), ['id', 'w', 'radius', 'fill', 'param:speed']);
  assert.deepEqual(of('string'), ['"bar"', '"#2a3a6a"']);
  assert.deepEqual(of('number'), ['60', '30', '2']);
  assert.deepEqual(of('comment'), ['// the bar']);
});

test('a press on any line picks what it writes, and the pick shows a span holding that line', () => {
  const lines = tsxLines(LAYERS);
  const rows = LAYERS.split('\n');
  const picked = new Map<string, number[]>();
  for (let n = 1; n <= rows.length; n++) {
    const p = lineToPick(lines, n);
    if (p.kind === 'none') continue;
    const span = pickLines(lines, p);
    assert.ok(span && span[0] <= n && n <= span[1], `line ${n}: ${JSON.stringify(p)} shows ${JSON.stringify(span)}`);
    const key = JSON.stringify(p);
    picked.set(key, [...(picked.get(key) ?? []), n]);
  }
  // the bar's line picks the bar; the badge layer's own line picks the layer; the composition's line picks nothing
  const line = (s: string) => rows.findIndex((r) => r.includes(s)) + 1;
  assert.deepEqual(lineToPick(lines, line('<Rect id="bar"')), { kind: 'node', layer: 'badge', node: 'bar' });
  assert.deepEqual(lineToPick(lines, line('<Layer id="badge"')), { kind: 'layer', layer: 'badge' });
  assert.deepEqual(lineToPick(lines, line('<Composition')), { kind: 'none' });
  // the title layer's opacity keyframes, on lines of their own inside its tag, pick the layer
  assert.deepEqual(lineToPick(lines, line('{ at: 0.8, value: 1')), { kind: 'layer', layer: 'title' });
  // every node of every layer is picked by some line
  for (const l of lines.filter((x) => x.path.length === 3 && lines.find((y) => y.path.join('/') === x.path.slice(0, 2).join('/'))?.tag === 'Layer'))
    assert.ok(picked.has(JSON.stringify({ kind: 'node', layer: l.path[1], node: l.path[2] })), l.path.join('/'));
  // a wire shows the attribute that takes it
  const wire = pickLines(lines, { kind: 'wire', layer: 'badge', from: 'ring', to: 'donut', port: 'in' })!;
  assert.ok(
    rows
      .slice(wire[0] - 1, wire[1])
      .join('\n')
      .includes("in={[ref('ring')"),
  );
  assert.equal(pickLines(lines, { kind: 'node', layer: 'badge', node: 'gone' }), null);
  // several layers show the span from the first to the last
  const badge = pickLines(lines, { kind: 'layer', layer: 'badge' })!;
  const dots = pickLines(lines, { kind: 'layer', layer: 'dots' })!;
  assert.deepEqual(pickLines(lines, { kind: 'layers', layers: ['dots', 'badge', 'gone'] }), [badge[0], dots[1]]);
  assert.equal(pickLines(lines, { kind: 'layers', layers: ['gone'] }), null);
});

const SEEDS = Number(process.env.SEEDS ?? 60);
const ONLY = process.env.SEED === undefined ? undefined : Number(process.env.SEED);
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2 ** 32;
  };
}

test('monkey: the lines a write changed are exactly the lines it put in', () => {
  assert.deepEqual(changedLines('a\nb\nc', 'a\nb\nc'), []);
  assert.deepEqual(changedLines('a\nb\nc', 'a\nB\nc'), [2]);
  assert.deepEqual(changedLines('a\nc', 'a\nb\nc'), [2]);
  assert.deepEqual(changedLines('a\nb\nc', 'a\nc'), []);
  for (let seed = 1; seed <= SEEDS; seed++) {
    if (ONLY !== undefined && seed !== ONLY) continue;
    const r = rng(seed);
    const before = LAYERS.split('\n');
    const after = [...before];
    const put = new Set<string>();
    // a few lines replaced or put in, each one no other line of the file has
    const n = 1 + Math.floor(r() * 4);
    for (let k = 0; k < n; k++) {
      const at = Math.floor(r() * after.length);
      const text = `      <Rect id="new-${seed}-${k}" w={${k}} />`;
      if (r() < 0.5) after.splice(at, 1, text);
      else after.splice(at, 0, text);
      put.add(text);
    }
    const got = changedLines(before.join('\n'), after.join('\n')).map((i) => after[i - 1]);
    assert.deepEqual(new Set(got), new Set(after.filter((l) => put.has(l))), `seed ${seed}`);
  }
});

test('a flash says what changed only for the same file read or written again with other text', () => {
  const a = { path: 'compositions/a.tsx', text: 'one\ntwo\nthree' };
  assert.deepEqual(flashFor(a, { ...a, text: 'one\n2\nthree' }), [2]);
  assert.equal(flashFor(a, a), null, 'the same text again flashes nothing');
  assert.equal(flashFor(a, { path: 'compositions/b.tsx', text: 'one' }), null, 'another file opened flashes nothing');
  assert.equal(flashFor({ path: 'compositions/a.tsx', text: null }, a), null, 'the first read flashes nothing');
  assert.equal(flashFor(a, { path: null, text: null }), null, 'closed, nothing');
});
