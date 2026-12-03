// The transition components (examples/transitions, the @moga/transitions bundle): each folder builds alone with the
// same cover.ts, every schema is valid with progress keyable, the cover is full at the middle of the element (where
// the cut goes) and gone at both ends, a keyed progress wins over the clock, and the library folder packs into one
// bundle of the six components and their guide. No browser; scene CI renders them (examples/transitions/golden).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkSchema } from '../ops/components.ts';
import { folderContents } from '../ops/bundles.ts';
import { createContext } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { PACKS, differingCopies } from '../scripts/official-package.ts';
import { phase, shutterOf } from '../examples/transitions/components/wipe-panels/cover.ts';
import { TRANSITIONS } from '../core/types.ts';

// the components' modules define their element class as they load: give them a stand-in outside the browser
(globalThis as { HTMLElement?: unknown }).HTMLElement ??= class {};
const { staggered } = await import('../examples/transitions/components/wipe-panels/component.ts');
const { shapePath, radiusAt, layerPhase } = await import('../examples/transitions/components/shape-reveal/component.ts');
const { tileDelays } = await import('../examples/transitions/components/tile-dissolve/component.ts');
const { dropsOf } = await import('../examples/transitions/components/ink-reveal/component.ts');
const { whipAt } = await import('../examples/transitions/components/whip-blur/component.ts');

const DIR = path.join(REPO, 'examples/transitions');
const TAGS = ['ink-reveal', 'light-sweep', 'shape-reveal', 'tile-dissolve', 'whip-blur', 'wipe-panels'];

test('six components, one shared cover.ts, valid schemas with progress keyable', () => {
  assert.deepEqual(fs.readdirSync(path.join(DIR, 'components')).sort(), TAGS);
  assert.deepEqual(differingCopies(PACKS.transitions!), []);
  for (const tag of TAGS) {
    const schema = checkSchema(tag, JSON.parse(fs.readFileSync(path.join(DIR, 'components', tag, 'schema.json'), 'utf8')));
    assert.ok(schema.properties.progress?.['x-m3e-animatable'], `${tag}.progress is keyable`);
    for (const [name, p] of Object.entries(schema.properties)) assert.ok(p.description, `${tag}.${name} says what it is`);
  }
});

test('covered at the middle, where the cut goes; clear at both ends', () => {
  assert.deepEqual(phase(0, 0.9, 0.06), { cover: 0, reveal: 0, covered: false });
  assert.equal(phase(0.45, 0.9, 0.06).covered, true);
  assert.ok(Math.abs(phase(0.9, 0.9, 0.06).reveal - 1) < 1e-9);
  // no end: 1.2 s
  assert.equal(phase(0.6, Infinity, 0.06).covered, true);
  // a keyed progress wins over the clock
  assert.deepEqual(phase(0, 0.9, 0.06, 1), { cover: 1, reveal: 0, covered: true });
  assert.ok(Math.abs(phase(0.45, 0.9, 0.06, 1.5).reveal - 0.5) < 1e-9);
  assert.ok(Math.abs(whipAt(0.45, 0.9, 0.03) - 1) < 1e-9);
  assert.equal(whipAt(0, 0.9, 0.03), 0);
});

test('panels start a stagger apart and all land together', () => {
  for (let i = 0; i < 3; i++) assert.equal(staggered(1, i, 3), 1);
  assert.ok(staggered(0.2, 0, 3) > staggered(0.2, 2, 3));
});

test('shapes morph point for point, and a full morph is a circle', () => {
  const a = shapePath('cookie', 0, 0, 0, 100, 0);
  const b = shapePath('flower', 0, 0, 0, 100, 0);
  assert.equal(a.split('L').length, b.split('L').length);
  for (const s of ['cookie', 'clover', 'burst', 'flower'] as const)
    for (let a = 0; a < 6.3; a += 0.1) {
      const r = radiusAt(s, a);
      assert.ok(r > 0.4 && r <= 1.0001, `${s} ${r}`);
    }
  assert.ok(shapePath('clover', 1, 0, 0, 100, 0).startsWith('M100.0 0.0'));
});

test('tiles ripple from the point given; ink drops are seeded', () => {
  const d = tileDelays(5, 3, 0, 0, 'ripple');
  assert.equal(d[0], 0);
  assert.equal(Math.max(...d), 1);
  assert.deepEqual(dropsOf(9, 7), dropsOf(9, 7));
  assert.notDeepEqual(dropsOf(9, 7), dropsOf(9, 8));
});

test('the library folder packs as one bundle: six components and their guide', () => {
  const { items, skipped } = folderContents(createContext(DIR).project, 'transitions');
  assert.deepEqual(items.map((i) => `${i.kind}:${i.name}`).sort(), [...TAGS.map((t) => `component:${t}`), 'skill:transitions']);
  assert.deepEqual(skipped, []);
});

test('motion blur: a 180° shutter is half a frame, none at 0 or while progress is keyed', () => {
  assert.ok(Math.abs(shutterOf(undefined, 60) - 1 / 120) < 1e-9);
  assert.ok(Math.abs(shutterOf(360, 30) - 1 / 30) < 1e-9);
  assert.equal(shutterOf(0, 60), 0);
  assert.equal(shutterOf(180, 60, 0.5), 0);
});

test('shape layers: the under colour leads in and trails out, both full at the cut', () => {
  assert.ok(layerPhase(0.2, 1, true) > layerPhase(0.2, 0, true));
  assert.ok(layerPhase(0.2, 0, false) > layerPhase(0.2, 1, false));
  for (const l of [0, 1] as const) for (const leads of [true, false]) assert.equal(layerPhase(1, l, leads), 1);
});

test('the slide-show transitions a group can take are described for the agent', () => {
  for (const t of ['slide', 'cover', 'uncover', 'cube', 'flip', 'split', 'clock', 'wipe', 'zoom-through'])
    assert.ok((TRANSITIONS as Record<string, string>)[t], t);
  const skill = fs.readFileSync(path.join(DIR, 'skills/transitions/SKILL.md'), 'utf8');
  for (const t of Object.keys(TRANSITIONS).filter((k) => !['cut', 'fade', 'push', 'zoom', 'blur', 'iris', 'ink'].includes(k)))
    assert.match(skill, new RegExp('`' + t + '`'));
});
