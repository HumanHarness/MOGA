// Where something is used (ops/element-search.ts): search kind element finds every element with a text or a pattern in
// any field, its own or its asset's, with its path, where it is and when it shows, so no read follows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { matcher } from '../ops/element-search.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (input: Record<string, unknown>) => registry.run('search', { kind: 'element', ...input }, ctx) as Promise<any[]>;

test('a token finds every element that takes it, with its path, the group it is in and when it shows', async () => {
  const hits = await run({ q: 'primary' });
  const kicker = hits.find((h) => h.id === 'kicker');
  assert.deepEqual(kicker, {
    kind: 'element',
    composition: 'teaser',
    id: 'kicker',
    type: 'shape',
    path: '/elements/0/elements/0',
    in: 'intro',
    time: '0–2.667s',
    matched: ['props.fill: {md.sys.color.primary}'],
  });
  // one it takes from its asset says so; the asset's library preview is not what is on screen
  const label = hits.find((h) => h.id === 'label1');
  assert.ok(label.matched.every((m: string) => m.startsWith('asset cardLabel: ') && !m.includes('preview')));
  // a nested composition's own fields, and a composition's meta
  assert.ok(hits.some((h) => h.id === 'endcard' && h.matched.includes('background: {md.sys.color.primary}')));
  assert.ok((await run({ q: 'surface' })).some((h) => h.id === 'meta' && h.path === '/meta'));
});

test('a pattern, one composition, and a limit', async () => {
  const pop = await run({ q: '/^motion\\.\\d+\\.use: pop$/' });
  assert.deepEqual(
    pop.map((h) => `${h.composition}/${h.id}`),
    ['teaser/cta', 'teaser-slash/skill', 'teaser-slash/send'],
  );
  assert.deepEqual(
    (await run({ q: 'pop', composition: 'teaser-slash', limit: 1 })).map((h) => h.id),
    ['skill'],
  );
  assert.equal((await run({ q: 'ctaButton' }))[0].matched[0], 'use: ctaButton');
  // its words come with it
  assert.ok((await run({ q: 'Team of Bots' })).some((h) => h.id === 'headline' && h.text === 'Team of Bots'));
});

test('text is matched in any case; a broken pattern or no text says so', async () => {
  assert.ok(matcher('PRIMARY')('fill: {md.sys.color.primary}'));
  assert.ok(!matcher('/^PRIMARY/')('primary'));
  await assert.rejects(run({ q: '/(/' }), /is not a regular expression/);
  await assert.rejects(run({}), /needs q/);
});
