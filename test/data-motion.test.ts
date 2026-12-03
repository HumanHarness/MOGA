// The data motion components (examples/data-motion, the @moga/data-motion bundle): each folder builds alone with the
// same data.ts, every schema is valid with its keyable props marked, hand-written data parses as a person means it,
// counts land on the value as written, reels land on their digits, and the library folder packs into one bundle of
// the six components and their guide. No browser; scene CI renders them (examples/data-motion/golden).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkSchema } from '../ops/components.ts';
import { folderContents } from '../ops/bundles.ts';
import { createContext } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { PACKS, differingCopies } from '../scripts/official-package.ts';
import { fmt, leaveAt, niceMax, parseRows, placesOf } from '../examples/data-motion/components/bar-chart/data.ts';

// the components' modules define their element class as they load: give them a stand-in outside the browser
(globalThis as { HTMLElement?: unknown }).HTMLElement ??= class {};
const { reelAt, partsOf } = await import('../examples/data-motion/components/count-up/component.ts');
const { smoothPath } = await import('../examples/data-motion/components/line-chart/component.ts');
const { fillAt } = await import('../examples/data-motion/components/unit-grid/component.ts');
const { deltaText } = await import('../examples/data-motion/components/dumbbell-chart/component.ts');

const DIR = path.join(REPO, 'examples/data-motion');
const TAGS = ['bar-chart', 'count-up', 'dumbbell-chart', 'line-chart', 'ring-stat', 'unit-grid'];

test('six components, one shared data.ts, valid schemas with keyable props marked', () => {
  assert.deepEqual(fs.readdirSync(path.join(DIR, 'components')).sort(), TAGS);
  assert.deepEqual(differingCopies(PACKS['data-motion']!), []);
  for (const tag of TAGS) {
    const schema = checkSchema(tag, JSON.parse(fs.readFileSync(path.join(DIR, 'components', tag, 'schema.json'), 'utf8')));
    const keyable = Object.entries(schema.properties).filter(([, p]) => p['x-m3e-animatable']);
    assert.ok(keyable.length, `${tag} exposes something to key`);
    for (const [name, p] of keyable) assert.ok(p.type === 'number' && typeof p.default === 'number', `${tag}.${name}`);
    for (const [name, p] of Object.entries(schema.properties)) assert.ok(p.description, `${tag}.${name} says what it is`);
  }
});

test('hand-written data parses as a person means it', () => {
  assert.deepEqual(parseRows('Q1: 12, Q2: 18.5, Q3: 27'), [
    { label: 'Q1', value: 12 },
    { label: 'Q2', value: 18.5 },
    { label: 'Q3', value: 27 },
  ]);
  // thousands separators, units, new lines and bare values
  assert.deepEqual(parseRows('Revenue: 1,200\nCost: 950%'), [
    { label: 'Revenue', value: 1200 },
    { label: 'Cost', value: 950 },
  ]);
  assert.deepEqual(
    parseRows('12, 18, 15').map((r) => r.value),
    [12, 18, 15],
  );
  // before > after, and a label with a colon in it keeps all but the last
  assert.deepEqual(parseRows('Render: 12 > 41; 10:00 run: 3 > 2'), [
    { label: 'Render', value: 41, from: 12 },
    { label: '10:00 run', value: 2, from: 3 },
  ]);
  assert.deepEqual(parseRows('nothing here, : , x: y'), []);
});

test('numbers read as written: places, grouping, signed changes, round axes', () => {
  assert.equal(placesOf(98.6, 12), 1);
  assert.equal(fmt(12480), '12,480');
  assert.equal(fmt(98.6, 1), '98.6');
  assert.equal(deltaText(12, 41, 0, '%'), '+29%');
  assert.equal(deltaText(41, 12, 0, ''), '−29');
  for (const v of [0.3, 7, 34, 41, 99, 1234]) {
    const { max, step } = niceMax(v);
    assert.ok(max >= v && max < v * 2.6 + 1, `${v} → ${max}`);
    assert.ok(Math.abs(max / step - 4) < 1e-9);
  }
});

test('reels: every one spins from 0 and lands on its digit, left before right', () => {
  const ease = (s: number, dur: number) => Math.min(1, Math.max(0, s / dur));
  const parts = partsOf(12480, 0);
  assert.equal(parts.map((p: { ch: string }) => p.ch).join(''), '12,480');
  const digits = parts.filter((p: { digit: number }) => p.digit >= 0);
  digits.forEach((p: { digit: number }, j: number) => {
    assert.equal(reelAt(p.digit, j, 0, ease), 0);
    assert.equal(reelAt(p.digit, j, 10, ease) % 10, p.digit);
  });
  // when the first reel has landed, the last is still turning
  const landedFirst = 1.5 * 0.75;
  assert.equal(reelAt(1, 0, landedFirst, ease) % 10, 1);
  assert.ok(reelAt(0, 4, landedFirst, ease) < reelAt(0, 4, 10, ease));
});

test('the line never swings past its points, and cells fill in order within the spread', () => {
  const d = smoothPath([
    [0, 100],
    [100, 0],
    [200, 0],
    [300, 50],
  ]);
  const ys = [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => Number(m[2]));
  assert.ok(Math.min(...ys) >= 0 && Math.max(...ys) <= 100, d);
  let last = -1;
  for (let i = 0; i < 73; i++) {
    const at = fillAt(i, 73, 1.2);
    assert.ok(at > last && at <= 1.2 + 1e-9);
    last = at;
  }
});

test('it leaves so it is gone at the element end, or after its hold', () => {
  assert.equal(leaveAt({ duration: 5 }, 2, 0), 4.6);
  assert.equal(leaveAt({ duration: 5 }, 2, 1), 3);
  assert.equal(leaveAt({ duration: 2.5 }, 2, 0), 3.5);
});

test('the library folder packs as one bundle: six components and their guide', () => {
  const { items, skipped } = folderContents(createContext(DIR).project, 'data-motion');
  assert.deepEqual(items.map((i) => `${i.kind}:${i.name}`).sort(), [...TAGS.map((t) => `component:${t}`), 'skill:data-motion']);
  assert.deepEqual(skipped, []);
});
