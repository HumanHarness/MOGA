// A tuned value set in the engine's source in place (runtime/engine-tune.ts), at the spans the engine reports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tsxPreview } from '../ops/engine-preview.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { tunedSource, type Editable } from '../runtime/engine-tune.ts';

const span = (src: string, path: string, text: string, from = 0): Editable => {
  const at = Buffer.from(src).indexOf(text, Buffer.from(src.slice(0, from)).length);
  return { path, start: at, end: at + Buffer.byteLength(text) };
};

test('a tuned place is written over the fixed value and over every key, after text that is not ASCII', () => {
  const src = '<Text id="t" text="托布" x={480} opacity={[{ at: 0, value: 0 }, { at: 1, value: 1 }]} />';
  const ed = [
    span(src, 't/x', '480'),
    span(src, 't/opacity/keys/0/value', '0', src.indexOf('value')),
    span(src, 't/opacity/keys/1/value', '1', src.lastIndexOf('value')),
  ];
  assert.equal(
    tunedSource(src, ed, { t: { x: 500.5, opacity: 0.4 } }),
    '<Text id="t" text="托布" x={500.5} opacity={[{ at: 0, value: 0.4 }, { at: 1, value: 0.4 }]} />',
  );
});

test('what cannot be set in place is left to a conversion', () => {
  const src = '<Rect id="r" x={(t) => t * 2} w={10} />';
  const ed: Editable[] = [{ ...span(src, 'r/x', '(t) => t * 2'), computed: true }, span(src, 'r/w', '10')];
  assert.equal(tunedSource(src, ed, { r: { x: 1 } }), null); // an expression
  assert.equal(tunedSource(src, ed, { r: { w: 20 } }), null); // a size the converter may change (a stroke inside it)
  assert.equal(tunedSource(src, ed, { r: { y: 5 } }), null); // not written in the source
  assert.equal(tunedSource(src, ed, { r: { opacity: '{x}' } }), null); // not a number
});

test('in a TSX composition as written, any number or quoted string the engine reports is set in place', () => {
  const src = '<Rect id="r" w={10} fill="#fff" x={(t) => t * 2} />';
  const ed: Editable[] = [span(src, 'r/w', '10'), span(src, 'r/fill', '"#fff"'), { ...span(src, 'r/x', '(t) => t * 2'), computed: true }];
  assert.equal(tunedSource(src, ed, { r: { w: 20, fill: '#123456' } }, true), '<Rect id="r" w={20} fill="#123456" x={(t) => t * 2} />');
  assert.equal(tunedSource(src, ed, { r: { fill: 3 } }, true), null); // a number over a string
  assert.equal(tunedSource(src, ed, { r: { x: 1 } }, true), null); // an expression
});

test('a TSX composition is served as written, with what is tuned set in its tree, and nothing outside the project', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsx-preview-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  const src =
    '<Composition id="a" width={640} height={360} fps={30} duration={2}>\n  <Group id="g">\n    <Text id="hi" text="hi" x={10} />\n  </Group>\n</Composition>';
  fs.writeFileSync(path.join(dir, 'compositions/a.tsx'), `export default (\n${src}\n);\n`);
  const plain = tsxPreview(dir, 'compositions/a.tsx', parseTsx);
  assert.ok('entry' in plain && plain.files[plain.entry]!.includes('x={10}'));
  assert.deepEqual(plain.pickable, { g: 'a', hi: 'a' });
  const tuned = tsxPreview(dir, 'compositions/a.tsx', parseTsx, { hi: { text: 'yo', x: [{ at: 0, value: 1 }] } });
  assert.ok('entry' in tuned && tuned.files[tuned.entry]!.includes('<Text id="hi" text="yo" x={[{"at":0,"value":1}]} />'));
  assert.throws(() => tsxPreview(dir, '../a.tsx', parseTsx));
  assert.throws(() => tsxPreview(dir, 'compositions/missing.tsx', parseTsx));
});
