// The effects ready to add (core/effect-presets.ts): every preset is a node the core writes on a layer with a chain from
// Draw to Output (its effect after the last picture, before Output) and refuses on a picture, and every one has its
// name and what it does in each of the Studio's languages (studio/locales/effects.yml), so the palette never shows a
// key or an empty card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { parseTsx } from '../ops/tsx-parse.ts';
import { EFFECT_PRESETS, presetFits } from '../core/effect-presets.ts';
import { addNode } from '../core/node-edits.ts';
import { drawnWith } from '../scripts/effect-previews.ts';
import { mixedWith, soundPreviews } from '../scripts/sound-previews.ts';
import { soundEffectKinds } from '../ops/tsx-compile.ts';

const root = path.join(import.meta.dirname, '..');
const LANGS = ['en', 'zh', 'zh-Hant', 'ja', 'ko', 'es', 'de', 'fr', 'pt'];

test('each preset fits a layer with Draw and Output and not a picture', () => {
  const tree = parseTsx(fs.readFileSync(path.join(root, 'engine/fixture/source/layers.tsx'), 'utf8'));
  const badge = tree.root[0]!.children.find((c) => c.id === 'badge')!;
  const picture = { id: 'photo', tag: 'Image', attrs: { src: '"media/picture.png"' }, children: [] };
  assert.equal(new Set(EFFECT_PRESETS.map((p) => p.id)).size, EFFECT_PRESETS.length, 'ids are unique');
  for (const p of EFFECT_PRESETS) {
    assert.deepEqual(presetFits(badge, p), { ok: true }, p.id);
    assert.equal(presetFits(picture, p).ok, false, p.id);
    const w = addNode(badge, { id: 'x', tag: p.tag, attrs: p.attrs });
    assert.ok(w.ok);
    const out = w.layer.children.find((c) => c.tag === 'Output')!;
    assert.match(out.attrs.in!, /ref\(["']x["']\)/, `${p.id} is what Output shows`);
  }
});

test('each preset has its name and hint in every language', () => {
  const words = parse(fs.readFileSync(path.join(root, 'studio/locales/effects.yml'), 'utf8')) as Record<string, Record<string, string>>;
  for (const p of EFFECT_PRESETS)
    for (const key of [`effects.${p.id}`, `effects.${p.id}_hint`])
      for (const lang of LANGS) assert.ok((words[key]?.[lang]?.trim().length ?? 0) > 1, `${key} in ${lang}`);
});

test('each preset has its picture, drawn with its values as they are now', () => {
  const dir = path.join(root, 'studio/presets/effects');
  const drawn = JSON.parse(fs.readFileSync(path.join(dir, 'previews.json'), 'utf8')) as Record<string, string>;
  for (const p of EFFECT_PRESETS) {
    assert.ok(fs.existsSync(path.join(dir, `${p.id}.webp`)), `${p.id}.webp`);
    assert.equal(drawn[p.id], drawnWith(p), `${p.id} changed since its picture was drawn: run node scripts/effect-previews.ts`);
  }
});

test('each sound card has its sound, mixed with its values as they are now, and its name in every language', async () => {
  const dir = path.join(root, 'studio/presets/sounds');
  const mixed = JSON.parse(fs.readFileSync(path.join(dir, 'previews.json'), 'utf8')) as Record<string, string>;
  const timeline = parse(fs.readFileSync(path.join(root, 'studio/locales/timeline.yml'), 'utf8')) as Record<string, Record<string, string>>;
  assert.ok(fs.existsSync(path.join(dir, 'original.m4a')), 'the test sound as it is');
  for (const p of soundPreviews(await soundEffectKinds())) {
    assert.ok(fs.existsSync(path.join(dir, `${p.id}.m4a`)), `${p.id} has its sound`);
    assert.equal(mixed[p.id], mixedWith(p), `${p.id} changed since its sound was mixed: run node scripts/sound-previews.ts`);
    const key = p.id.startsWith('voice-') ? `timeline.voice_${p.id.slice(6)}` : `timeline.effect_${p.id.slice(7)}`;
    for (const lang of LANGS) assert.ok(timeline[key]?.[lang], `${key} ${lang}`);
  }
});
