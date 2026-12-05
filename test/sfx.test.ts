// MOGA's sound-effects library (scripts/sfx/): every recipe is named by the scheme, carries its words in English and
// Chinese, and renders clean, bounded, deterministic audio (rendered here at 16 kHz to stay fast; times are seconds, so
// the length is the same at 48 kHz).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, NAME } from '../scripts/sfx/recipe.ts';
import { RECIPES } from '../scripts/sfx/recipes/index.ts';
import { dbToGain, peak } from '../scripts/sfx/synth.ts';

const SR = 16000;

test('the library has 80 recipes, as many per category as planned, with unique names that follow the scheme', () => {
  assert.equal(RECIPES.length, 80);
  for (const [cat, n] of Object.entries(CATEGORIES)) assert.equal(RECIPES.filter((r) => r.category === cat).length, n, cat);
  assert.equal(new Set(RECIPES.map((r) => r.name)).size, RECIPES.length);
  assert.equal(new Set(RECIPES.map((r) => r.seed)).size, RECIPES.length);
  for (const r of RECIPES) {
    assert.match(r.name, NAME, r.name);
    assert.ok(r.name.startsWith(`sfx/${r.category}/${r.category}-`), r.name);
  }
});

test('every recipe has an English and a Chinese title and description, and at most 8 short lowercase tags', () => {
  for (const r of RECIPES) {
    for (const w of [r.title, r.description]) {
      assert.ok(w.en.trim().length > 0, `${r.name} en`);
      assert.match(w.zh, /[一-鿿]/, `${r.name} zh`);
    }
    assert.match(r.description.en, /\d s\b/, `${r.name}: its description says how long it is`);
    assert.ok(r.tags.length > 0 && r.tags.length <= 8, `${r.name}: ${r.tags.length} tags`);
    assert.ok(r.tags.includes(r.category), r.name);
    for (const t of r.tags) assert.match(t, /^[a-z][a-z0-9-]*$/, `${r.name}: tag ${t}`);
  }
});

test('every recipe renders clean stereo: no NaN, peak at most -0.9 dBFS, 0.05-8 s, a silent first sample, the same twice', () => {
  const limit = dbToGain(-0.9);
  for (const r of RECIPES) {
    const a = r.render(SR);
    assert.equal(a.length, 2, r.name);
    assert.equal(a[0].length, a[1].length, r.name);
    for (const ch of a) for (const v of ch) assert.ok(Number.isFinite(v), `${r.name}: NaN or Infinity`);
    assert.ok(peak(a) <= limit, `${r.name}: peak ${peak(a)}`);
    assert.ok(peak(a) > 0.05, `${r.name}: nearly silent`);
    const dur = a[0].length / SR;
    assert.ok(dur >= 0.05 && dur <= 8, `${r.name}: ${dur} s`);
    assert.ok(Math.abs(a[0][0]) < 1e-3 && Math.abs(a[1][0]) < 1e-3, `${r.name}: starts with a click`);
    assert.ok(Math.abs(a[0][a[0].length - 1]) < 1e-3 && Math.abs(a[1][a[1].length - 1]) < 1e-3, `${r.name}: ends with a click`);
    const b = r.render(SR);
    assert.ok(
      a.every((ch, c) => ch.every((v, i) => v === b[c][i])),
      `${r.name}: not deterministic`,
    );
  }
});

test('the official packages: @moga/sfx with every category, and one package per category', async () => {
  const { packagesOf, wordsOf } = await import('../scripts/sfx-package.ts');
  const all = packagesOf();
  assert.equal(all.length, 1 + Object.keys(CATEGORIES).length);
  assert.equal(all[0].name, '@moga/sfx');
  assert.deepEqual(all[0].categories, Object.keys(CATEGORIES));
  assert.deepEqual(
    packagesOf('pop').map((p) => [p.name, p.categories]),
    [['@moga/sfx-pop', ['pop']]],
  );
  // a sound is found by its words in either language and by its tags
  const words = wordsOf(RECIPES[0]);
  assert.ok(words.includes(RECIPES[0].description.en) && words.includes(RECIPES[0].description.zh) && words.includes(`#${RECIPES[0].tags[0]}`));
});
