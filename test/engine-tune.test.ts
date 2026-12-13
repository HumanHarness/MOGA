// A tuned value set in the engine's source in place (runtime/engine-tune.ts), at the spans the engine reports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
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
