// The product UI components (examples/product-ui, the @moga/product-ui bundle): each folder builds alone with the same
// ui.ts, every schema is valid with its keyable props marked, the pointer arrives where and when it is told, typing is
// steady and the same every render, and the library folder packs into one bundle of the eight components and their
// guide. No browser; scene CI renders them (examples/product-ui/golden).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkSchema } from '../ops/components.ts';
import { folderContents } from '../ops/bundles.ts';
import { createContext } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { PACKS, differingCopies } from '../scripts/official-package.ts';

// the components' modules define their element class as they load: give them a stand-in outside the browser
(globalThis as { HTMLElement?: unknown }).HTMLElement ??= class {};
const { parseStops, tipAt } = await import('../examples/product-ui/components/cursor-click/component.ts');
const { typedAt } = await import('../examples/product-ui/components/browser-frame/component.ts');

const DIR = path.join(REPO, 'examples/product-ui');
const TAGS = ['browser-frame', 'callout-note', 'cursor-click', 'device-3d', 'laptop-frame', 'phone-frame', 'spot-light', 'toast-note'];

test('eight components, one shared ui.ts, valid schemas, every prop described', () => {
  assert.deepEqual(fs.readdirSync(path.join(DIR, 'components')).sort(), TAGS);
  assert.deepEqual(differingCopies(PACKS['product-ui']!), []);
  for (const tag of TAGS) {
    const schema = checkSchema(tag, JSON.parse(fs.readFileSync(path.join(DIR, 'components', tag, 'schema.json'), 'utf8')));
    for (const [name, p] of Object.entries(schema.properties)) {
      assert.ok(p.description, `${tag}.${name} says what it is`);
      if (p['x-m3e-animatable']) assert.ok(p.type === 'number' && typeof p.default === 'number', `${tag}.${name}`);
    }
  }
  // three.js travels with its licence
  assert.ok(fs.existsSync(path.join(DIR, 'components/device-3d/THREE-LICENSE.txt')));
});

test('the pointer: at each stop when told, clicks where asked, on its way in between', () => {
  const stops = parseStops(['100 100', '500 300 click', '200 600'], [0.5, 2]);
  assert.deepEqual(
    stops.map((s) => [s.x, s.y, s.click, s.at]),
    [
      [100, 100, false, 0.5],
      [500, 300, true, 2],
      [200, 600, false, 3.2],
    ],
  );
  const ease = (s: number, d: number) => Math.min(1, Math.max(0, s / d));
  for (const s of stops) {
    const at = tipAt(s.at, stops, 0.8, ease);
    assert.deepEqual([Math.round(at.x), Math.round(at.y)], [s.x, s.y]);
  }
  // it rests until it must leave (0.8 s before arriving), then is part of the way
  assert.deepEqual(tipAt(1, stops, 0.8, ease), { x: 100, y: 100, k: 1, i: 0 });
  const mid = tipAt(1.6, stops, 0.8, ease);
  assert.ok(mid.x > 100 && mid.x < 500);
  // after a click it waits for the press to land before moving on
  assert.equal(tipAt(2.25, stops, 2, ease).x, 500);
});

test('typing the address: in order, about 14 a second, the same every render', () => {
  let last = 0;
  for (let s = 0; s < 3; s += 0.05) {
    const n = typedAt(26, s);
    assert.ok(n >= last && n <= 26);
    last = n;
  }
  assert.equal(typedAt(26, -1), 0);
  assert.equal(typedAt(26, 5), 26);
  assert.ok(typedAt(28, 1) > 9 && typedAt(28, 1) < 20);
  assert.equal(typedAt(26, 1.234), typedAt(26, 1.234));
});

test('the library folder packs as one bundle: eight components and their guide', () => {
  const { items, skipped } = folderContents(createContext(DIR).project, 'product-ui');
  assert.deepEqual(items.map((i) => `${i.kind}:${i.name}`).sort(), [...TAGS.map((t) => `component:${t}`), 'skill:product-ui']);
  assert.deepEqual(skipped, []);
});
