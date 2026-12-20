import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { longestNumber, numberKind, numberPrecision, shownNumber, typedNumber } from '../core/number-precision.ts';

const FORMAT = path.join(import.meta.dirname, '../engine/format/src/format.rs');

test('every number attribute the format declares has a precision kind', () => {
  const declared = new Set([...fs.readFileSync(FORMAT, 'utf8').matchAll(/p\("(\w+)", Type::Number,/g)].map((m) => m[1]!));
  assert.ok(declared.size > 50, 'the format still declares its attributes with p("name", Type::Number, …)');
  const missing = [...declared].filter((a) => numberKind(a) === null);
  assert.deepEqual(missing, [], 'add these to a set in core/number-precision.ts');
});

test('a pixel size shows whole when it is whole and a fraction when it has one', () => {
  const { decimals } = numberPrecision('w');
  assert.equal(shownNumber(1920, decimals), '1920');
  assert.equal(shownNumber(960.5, decimals), '960.5');
  assert.ok(shownNumber(540.25, decimals).length < '540.25'.length);
});

test('anchor points use local pixels and layout origins use fractions', () => {
  for (const axis of ['X', 'Y']) {
    assert.equal(numberKind(`anchor${axis}`), 'px');
    assert.equal(numberKind(`origin${axis}`), 'ratio');
  }
});

test('a whole attribute never shows a fraction and steps by whole numbers', () => {
  const p = numberPrecision('sides', 0.01);
  assert.equal(p.decimals, 0);
  assert.ok(p.step >= 1);
  assert.equal(shownNumber(6.4, p.decimals), '6');
});

test('a camera shows zoom as a ratio and its resolved focus distance in pixels', () => {
  assert.equal(numberKind('zoom'), 'ratio');
  assert.equal(numberKind('focusDistance'), 'px');
  assert.equal(numberKind('focusOn'), null);
});

test('a ratio shows finer than a pixel or an angle', () => {
  assert.ok(numberPrecision('opacity').decimals > numberPrecision('x').decimals);
  assert.ok(numberPrecision('opacity').decimals > numberPrecision('rotate').decimals);
});

test('an attribute the format does not declare follows its step, no finer than a ratio', () => {
  assert.equal(numberPrecision('myInput', 1).decimals, 0);
  assert.ok(numberPrecision('myInput', 0.0001).decimals <= numberPrecision('opacity').decimals);
});

test('the value being typed is the value as written, without float dust', () => {
  assert.equal(typedNumber(540.25), '540.25');
  assert.equal(typedNumber(0.1 + 0.2), '0.3');
  assert.equal(shownNumber(-0.001, 2), '0');
});

test('the longest number of a range is never shorter than a number shown from it', () => {
  for (const [min, max, decimals] of [
    [0, 1, 2],
    [-360, 360, 1],
    [-1000, 1000, 2],
    [0, 100, 0],
    [-0.5, 0.9, 2],
  ] as const) {
    const room = longestNumber(min, max, decimals);
    for (let k = 0; k <= 997; k++) assert.ok(shownNumber(min + ((max - min) * k) / 997, decimals).length <= room, `${min}..${max} at ${k}`);
  }
});
