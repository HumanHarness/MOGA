// The launch components (examples/launch, the @moga/launch bundle): each folder builds alone with the same launch.ts,
// every schema is valid, a claim splits into its phrases, a countdown ticks and flips in order, a name's reels end on
// its own letters and are the same every render, an address types one character at a time, a view box parses, and
// the library folder packs into one bundle of the five components and their guide.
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
const { phrasesOf, phraseAt } = await import('../examples/launch/components/claim-slam/component.ts');
const { tickAt } = await import('../examples/launch/components/countdown-flip/component.ts');
const { reelOf } = await import('../examples/launch/components/name-reveal/component.ts');
const { typedAt } = await import('../examples/launch/components/url-reveal/component.ts');
const { viewOf } = await import('../examples/launch/components/logo-draw/component.ts');

const DIR = path.join(REPO, 'examples/launch');
const TAGS = ['claim-slam', 'countdown-flip', 'logo-draw', 'name-reveal', 'url-reveal'];

test('five components, one shared launch.ts, valid schemas that say what every prop is', () => {
  assert.deepEqual(fs.readdirSync(path.join(DIR, 'components')).sort(), TAGS);
  assert.deepEqual(differingCopies(PACKS.launch!), []);
  for (const tag of TAGS) {
    const schema = checkSchema(tag, JSON.parse(fs.readFileSync(path.join(DIR, 'components', tag, 'schema.json'), 'utf8')));
    for (const [name, p] of Object.entries(schema.properties)) assert.ok(p.description, `${tag}.${name} says what it is`);
    for (const [name, p] of Object.entries(schema.properties).filter(([, q]) => q['x-m3e-animatable'])) assert.equal(p.type, 'number', `${tag}.${name}`);
  }
});

test('a claim splits after its sentence ends or at bars, and each phrase has its beat', () => {
  assert.deepEqual(phrasesOf('Faster. Simpler. Yours.'), ['Faster.', 'Simpler.', 'Yours.']);
  assert.deepEqual(phrasesOf('Build it | Ship it'), ['Build it', 'Ship it']);
  assert.deepEqual(phrasesOf('更快。更简单。'), ['更快。', '更简单。']);
  assert.deepEqual(phraseAt(0.1, 0.2, 0.6, 3), { i: -1, since: 0 });
  assert.equal(phraseAt(0.9, 0.2, 0.6, 3).i, 1);
  assert.equal(phraseAt(9, 0.2, 0.6, 3).i, 2, 'the last phrase holds');
});

test('a countdown shows its numbers in order, flips between them and ends on zero', () => {
  const seen: number[] = [];
  for (let t = 0; t < 4; t += 0.05) {
    const { n, k } = tickAt(t, 0.4, 1, 3, 0.3);
    assert.ok(k >= 0 && k <= 1);
    if (seen.at(-1) !== n) seen.push(n);
  }
  assert.deepEqual(seen, [3, 2, 1, 0]);
  const mid = tickAt(1.55, 0.4, 1, 3, 0.3);
  assert.deepEqual([mid.n, mid.prev], [2, 3]);
  assert.equal(tickAt(1.55, 0.4, 1, 3, 0.3).k.toFixed(2), '0.50');
});

test("a name's reels end on its own letters, matching case, the same every render", () => {
  for (const [i, ch] of [...'Lumen'].entries()) {
    const reel = reelOf(ch, i, 8);
    assert.equal(reel.length, 9);
    assert.equal(reel.at(-1), ch);
    assert.deepEqual(reel, reelOf(ch, i, 8));
    assert.ok(reel.slice(0, -1).every((g) => (ch === ch.toUpperCase() ? g === g.toUpperCase() : g === g.toLowerCase())));
  }
  assert.deepEqual(reelOf(' ', 3, 8), [' ']);
});

test('an address types one character at a time; a view box parses or falls back', () => {
  assert.equal(typedAt(1, 1, 0.1, 9), 1);
  assert.equal(typedAt(1.25, 1, 0.1, 9), 3);
  assert.equal(typedAt(9, 1, 0.1, 9), 9);
  assert.deepEqual(viewOf('0 0 24 24'), [0, 0, 24, 24]);
  assert.deepEqual(viewOf('0,0,512,256'), [0, 0, 512, 256]);
  assert.deepEqual(viewOf('nope'), [0, 0, 100, 100]);
});

test('the library folder packs as one bundle: five components and their guide', () => {
  const { items, skipped } = folderContents(createContext(DIR).project, 'launch');
  assert.deepEqual(items.map((i) => `${i.kind}:${i.name}`).sort(), [...TAGS.map((t) => `component:${t}`), 'skill:launch']);
  assert.deepEqual(skipped, []);
});
