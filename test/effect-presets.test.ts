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
import { compileTsxSources } from '../ops/tsx-compile.ts';
import { printTree } from '../core/tsx-tree.ts';
import { addNode, broken } from '../core/node-edits.ts';
import { drawnWith } from '../scripts/effect-previews.ts';
import { mixedWith, soundPreviews } from '../scripts/sound-previews.ts';
import { soundEffectKinds } from '../ops/tsx-compile.ts';

const root = path.join(import.meta.dirname, '..');
const LANGS = ['en', 'zh', 'zh-Hant', 'ja', 'ko', 'es', 'de', 'fr', 'pt'];

test('each preset fits a layer with Draw and Output and not a picture', () => {
  const tree = parseTsx(fs.readFileSync(path.join(root, 'engine/fixture/source/layers.tsx'), 'utf8'));
  const badge = tree.root[0]!.children.find((c) => c.id === 'badge')!;
  const title = tree.root[0]!.children.find((c) => c.id === 'title')!;
  const picture = { id: 'photo', tag: 'Image', attrs: { src: '"media/picture.png"' }, children: [] };
  assert.equal(new Set(EFFECT_PRESETS.map((p) => p.id)).size, EFFECT_PRESETS.length, 'ids are unique');
  for (const p of EFFECT_PRESETS) {
    assert.deepEqual(presetFits(badge, p), { ok: true }, p.id);
    assert.equal(presetFits(picture, p).ok, false, p.id);
    assert.ok(presetFits(title, p).ok);
    const appended = addNode(title, { id: 'next', tag: p.tag, attrs: p.attrs });
    assert.ok(appended.ok);
    assert.deepEqual(appended.layer.children.slice(0, -2), title.children.slice(0, -1));
    assert.equal(appended.layer.children.at(-2)?.attrs.in, '{ref("title-glow")}');
    assert.deepEqual(broken(appended.layer), []);
    const w = addNode(badge, { id: 'x', tag: p.tag, attrs: p.attrs });
    assert.ok(w.ok);
    const out = w.layer.children.find((c) => c.tag === 'Output')!;
    assert.match(out.attrs.in!, /ref\(["']x["']\)/, `${p.id} is what Output shows`);
  }
});

test('each picture preset turns a standalone text into one editable, compilable chain', async () => {
  const tree = parseTsx(`export default (<Composition id="film" width={640} height={360} fps={30} duration={3}>
    <Text id="title" start={0.5} duration={2} x={[{at:0,value:240},{at:1,value:320}]} y={180} rotate={8} opacity={0.7} blend="screen"
      text="Hello" size={60} color="#ff4422" split="chars" unitY={t=>t*4} label="green" />
  </Composition>);`);
  const film = tree.root[0]!;
  const title = film.children[0]!;
  for (const preset of EFFECT_PRESETS) {
    assert.ok(presetFits(title, preset).ok, preset.id);
    const w = addNode(title, { id: 'fx', tag: preset.tag, attrs: preset.attrs });
    assert.ok(w.ok);
    assert.deepEqual(broken(w.layer), []);
    assert.deepEqual(
      w.layer.children.map((e) => e.tag),
      ['Text', 'Draw', preset.tag, 'Output'],
    );
    const text = w.layer.children[0]!;
    assert.deepEqual(Object.keys(text.attrs).sort(), ['color', 'size', 'split', 'text', 'unitY']);
    assert.deepEqual({ ...text.attrs, ...w.layer.attrs }, title.attrs);
    const src = printTree({ ...tree, root: [{ ...film, children: [w.layer] }] });
    const result = await compileTsxSources('film.tsx', { 'film.tsx': src });
    assert.deepEqual(result.diagnostics, [], preset.id + ': ' + JSON.stringify(result.diagnostics));
    assert.ok(result.composition);
  }
  for (const tag of ['Displace', 'HighPass', 'Rect']) assert.ok(!addNode(title, { id: 'x', tag }).ok);
  for (const id of ['title-text', 'title-draw', 'title-out']) assert.ok(!addNode(title, { id, tag: 'Blur' }).ok);
  assert.ok(!addNode(title, { id: 'x', tag: 'Blur' }, ['missing']).ok);
  assert.equal(title.tag, 'Text');
  assert.deepEqual(title.children, []);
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
