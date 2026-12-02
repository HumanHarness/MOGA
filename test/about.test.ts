import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { formatStars, isFresh, readStars, STARS_TTL } from '../studio/about.ts';
import { credits, repoLink } from '../scripts/studio-licenses.ts';

test('the star count reads like GitHub’s own button', () => {
  assert.equal(formatStars(0), '0');
  assert.equal(formatStars(999), '999');
  assert.equal(formatStars(1000), '1k');
  assert.equal(formatStars(1234), '1.2k');
  assert.equal(formatStars(12345), '12k');
});

test('a kept star count is used for an hour, and nothing broken passes for one', () => {
  const now = 10 * STARS_TTL;
  assert.deepEqual(readStars(JSON.stringify({ n: 5, at: now })), { n: 5, at: now });
  for (const bad of [null, '', 'nope', '{"n":-1,"at":0}', '{"n":"5","at":0}', '{"n":1.5,"at":0}', '{"n":3}']) assert.equal(readStars(bad), null);
  assert.equal(isFresh({ n: 5, at: now - STARS_TTL + 1 }, now), true);
  assert.equal(isFresh({ n: 5, at: now - STARS_TTL }, now), false);
  // a clock set back makes it stale, not fresh for ever
  assert.equal(isFresh({ n: 5, at: now + 1000 }, now), false);
  assert.equal(isFresh(null, now), false);
});

test('a package’s repository becomes a link a person can open', () => {
  assert.equal(repoLink('git+https://github.com/facebook/stylex.git'), 'https://github.com/facebook/stylex');
  assert.equal(repoLink('github:eemeli/yaml'), 'https://github.com/eemeli/yaml');
  assert.equal(repoLink('mapbox/pixelmatch'), 'https://github.com/mapbox/pixelmatch');
  assert.equal(repoLink('git@github.com:a/b.git'), 'https://github.com/a/b');
  assert.equal(repoLink({ url: 'https://github.com/vercel/ai.git', directory: 'packages/ai' }), 'https://github.com/vercel/ai/tree/HEAD/packages/ai');
  assert.equal(repoLink(undefined), null);
});

test('the credits list every package MOGA depends on, each with a licence and a link', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const list = credits();
  const names = new Set(list.map((c) => c.name));
  for (const name of [...Object.keys(pkg.dependencies), ...Object.keys(pkg.devDependencies)]) assert.ok(names.has(name), name);
  for (const c of list) {
    assert.ok(c.license && c.license !== 'UNKNOWN', `${c.name} has no licence`);
    assert.match(c.url, /^https:\/\//, c.name);
  }
  // what the Studio shows is what the packages say now
  const shown = JSON.parse(fs.readFileSync(new URL('../studio/licenses.json', import.meta.url), 'utf8'));
  assert.deepEqual(shown.credits, list);
});
