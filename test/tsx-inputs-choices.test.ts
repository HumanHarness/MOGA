// The Studio's choice lists offer what the engine takes: a blend mode the format accepts is in the property menu, and
// the menu offers nothing the format would refuse (the menu had only four of its modes).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { choices } from '../core/tsx-inputs.ts';

const FORMAT = fs.readFileSync(path.join(import.meta.dirname, '../engine/format/src/format.rs'), 'utf8');

/** A `const NAME: &[&str] = &[...]` list in engine/format. */
const list = (name: string) => {
  const body = new RegExp(`const ${name}: &\\[&str\\] = &\\[([^\\]]*)\\]`).exec(FORMAT)?.[1];
  assert.ok(body, `${name} in format.rs`);
  return [...body.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
};

test('the blend menu offers every mode the engine takes, in its order', () => {
  assert.deepEqual(choices.blend, list('BLENDS'));
});

test('the fit and align menus match the engine', () => {
  assert.deepEqual(choices.fit, list('FITS'));
  assert.deepEqual(choices.align, list('ALIGNS'));
});
