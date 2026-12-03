// The background components (examples/backgrounds, the @moga/backgrounds bundle): each folder builds alone with the
// same bg.ts, every schema is valid with its keyable props marked, colours parse from every form the scheme gives,
// scheme roles and written colours mix in a list, fades meet at the element's ends, beats run once each, the shaders draw from a hash (never
// a random source), and the library folder packs into one bundle of the five components and their guide.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkSchema } from '../ops/components.ts';
import { folderContents } from '../ops/bundles.ts';
import { createContext } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { PACKS, differingCopies } from '../scripts/official-package.ts';

const { rgbOf, colorsOf, fadeOf, beatsOf, beatAt } = await import('../examples/backgrounds/components/mesh-gradient/bg.ts');

const DIR = path.join(REPO, 'examples/backgrounds');
const TAGS = ['dot-field', 'film-grain', 'halftone-dots', 'light-sweep', 'mesh-gradient'];

test('five components, one shared bg.ts, valid schemas with keyable props marked', () => {
  assert.deepEqual(fs.readdirSync(path.join(DIR, 'components')).sort(), TAGS);
  assert.deepEqual(differingCopies(PACKS.backgrounds!), []);
  for (const tag of TAGS) {
    const schema = checkSchema(tag, JSON.parse(fs.readFileSync(path.join(DIR, 'components', tag, 'schema.json'), 'utf8')));
    const keyable = Object.entries(schema.properties).filter(([, p]) => p['x-m3e-animatable']);
    assert.ok(keyable.length > 0, `${tag} exposes something to key`);
    for (const [name, p] of keyable) assert.equal(p.type, 'number', `${tag}.${name} is a number`);
  }
});

test('colours parse from hex, short hex, hex with alpha and rgb()', () => {
  assert.deepEqual(rgbOf('#ff0000'), [1, 0, 0]);
  assert.deepEqual(rgbOf('#0f0'), [0, 1, 0]);
  assert.deepEqual(rgbOf('#0000ff80'), [0, 0, 1]);
  assert.deepEqual(rgbOf('rgb(255, 0, 255)'), [1, 0, 1]);
  assert.deepEqual(rgbOf('rgba(0 255 0 / 0.5)'), [0, 1, 0]);
  assert.deepEqual(rgbOf('nonsense'), [0.5, 0.5, 0.5]);
});

test('a colour list mixes scheme roles and written colours, else falls back', () => {
  const ctx = {
    token: (n: string) => (n === 'md.sys.color.primary' ? '#ff0000' : '#000000'),
  };
  assert.deepEqual(colorsOf(ctx, 'primary, #00ff00', ['x']), [
    [1, 0, 0],
    [0, 1, 0],
  ]);
  assert.deepEqual(colorsOf(ctx, ' , ', ['primary']), [[1, 0, 0]]);
});

test('a fade rises from the start and falls to the end; none is always full', () => {
  const ctx = { duration: 10 };
  assert.equal(fadeOf(0, ctx, 1), 0);
  assert.equal(fadeOf(0.5, ctx, 1), 0.5);
  assert.equal(fadeOf(5, ctx, 1), 1);
  assert.equal(fadeOf(10, ctx, 1), 0);
  assert.equal(fadeOf(0, ctx, 0), 1);
  assert.equal(fadeOf(3, { duration: Infinity }, 1), 1);
});

test('beats parse as written, and each runs its move once, the latest cutting the one before short', () => {
  assert.deepEqual(beatsOf(' 3, 1.5,, x, -1'), [1.5, 3]);
  assert.deepEqual(beatsOf(''), []);
  const ctx = { ease: (e: unknown, s: number) => s / (e as { dur: number }).dur };
  assert.equal(beatAt(1, [1.5, 3], 1.2, ctx), 0, 'nothing before the first beat');
  assert.equal(beatAt(2.1, [1.5, 3], 1.2, ctx).toFixed(2), '0.50');
  assert.equal(beatAt(2.8, [1.5, 3], 1.2, ctx), 0, 'over once it has run');
  assert.equal(beatAt(3.3, [1.5, 3], 1.2, ctx).toFixed(2), '0.25');
});

test('every frame comes from time alone: no random source in any component', () => {
  for (const tag of TAGS)
    for (const f of fs.readdirSync(path.join(DIR, 'components', tag)))
      assert.doesNotMatch(fs.readFileSync(path.join(DIR, 'components', tag, f), 'utf8'), /Math\.random|Date\.now|performance\.now/, `${tag}/${f}`);
});

test('the library folder packs as one bundle: five components and their guide', () => {
  const { items, skipped } = folderContents(createContext(DIR).project, 'backgrounds');
  assert.deepEqual(items.map((i) => `${i.kind}:${i.name}`).sort(), [...TAGS.map((t) => `component:${t}`), 'skill:backgrounds']);
  assert.deepEqual(skipped, []);
});
