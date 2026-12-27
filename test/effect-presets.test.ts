// The effects ready to add (core/effect-presets.ts): every preset is a node the core writes on a layer with a chain from
// Draw to Output (its effect after the last picture, before Output) or inside a video or an image, and every one has its
// name and what it does in each of the Studio's languages (studio/locales/effects.yml), so the palette never shows a
// key or an empty card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse } from 'yaml';
import { parseTsx } from '../ops/tsx-parse.ts';
import { EFFECT_PRESETS, presetFits } from '../core/effect-presets.ts';
import { FORMAT } from '../core/format-version.ts';
import { compileTsx, compileTsxSources, tsxBoxesAt } from '../ops/tsx-compile.ts';
import { readTsx, writeTsxNodes } from '../ops/tsx-nodes.ts';
import { schedules } from './collaboration-seeds.ts';
import { printTree } from '../core/tsx-tree.ts';
import { addNode, broken } from '../core/node-edits.ts';
import { drawnWith } from '../scripts/effect-previews.ts';
import { mixedWith, soundPreviews } from '../scripts/sound-previews.ts';
import { soundEffectKinds } from '../ops/tsx-compile.ts';

const root = path.join(import.meta.dirname, '..');
const LANGS = ['en', 'zh', 'zh-Hant', 'ja', 'ko', 'es', 'de', 'fr', 'pt'];

test('each preset fits a layer with Draw and Output, a video and an image, and not a sound', () => {
  const tree = parseTsx(fs.readFileSync(path.join(root, 'engine/fixture/source/layers.tsx'), 'utf8'));
  const badge = tree.root[0]!.children.find((c) => c.id === 'badge')!;
  const title = tree.root[0]!.children.find((c) => c.id === 'title')!;
  const media = (tag: string) => ({ id: 'photo', tag, attrs: { src: '"media/picture.png"' }, children: [] });
  assert.equal(new Set(EFFECT_PRESETS.map((p) => p.id)).size, EFFECT_PRESETS.length, 'ids are unique');
  for (const p of EFFECT_PRESETS) {
    assert.deepEqual(presetFits(badge, p), { ok: true }, p.id);
    for (const tag of ['Image', 'Video']) {
      assert.deepEqual(presetFits(media(tag), p), { ok: true }, `${p.id} ${tag}`);
      const on = addNode(media(tag), { id: 'x', tag: p.tag, attrs: p.attrs });
      assert.ok(on.ok);
      assert.deepEqual({ ...on.layer, children: [] }, media(tag), 'the clip itself is as it was');
      assert.deepEqual(
        on.layer.children.map((c) => [c.tag, c.attrs.in]),
        [
          [p.tag, '{ref("photo")}'],
          ['Output', '{ref("x")}'],
        ],
      );
      assert.deepEqual(broken(on.layer), []);
    }
    assert.equal(presetFits(media('Audio'), p).ok, false, p.id);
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

/** A film that places another composition, its attributes given, with the engine's reading of both. */
function placing(attrs: string, more = '') {
  const card = `export const params = { title: { type: "string", default: "Hi" }, label: { type: "string", default: "low" } };
export default function Card() {
  return (
    <Group id="root">
      <Text id="words" text={title} x={320} y={180} size={40} color="#fff" />
      <Text id="small" text={label} x={320} y={260} size={20} color="#fff" start={1} />
      <Audio id="voice" src="/media/voice.wav" />
    </Group>
  );
}
`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-placed-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ format: FORMAT }));
  fs.writeFileSync(path.join(dir, 'compositions/card.tsx'), card);
  fs.writeFileSync(
    path.join(dir, 'compositions/film.tsx'),
    `import Card from "./card.tsx";

export default (
  <Composition id="film" width={640} height={360} fps={30} duration={6}>
    <Card id="card"${attrs} />${more}
  </Composition>
);
`,
  );
  return { dir, tree: readTsx(dir, 'compositions/film.tsx').tree };
}
/** What is drawn of the card's words, and when each of its sounds is heard. */
async function played(dir: string) {
  const rel = 'compositions/film.tsx';
  const boxes = await tsxBoxesAt(dir, rel, [0.2, 0.9, 1.7, 2.6, 4]);
  assert.ok('frames' in boxes, JSON.stringify(boxes));
  const { composition, diagnostics } = await compileTsx(dir, rel);
  assert.deepEqual(
    diagnostics.filter((d) => d.severity === 'error'),
    [],
  );
  const words = (id: string) => /(^|\/)(words|small)$/.exec(id)?.[2];
  const round = (n: number) => +n.toFixed(3);
  return {
    seen: boxes.frames.map((f) => f.filter((b) => words(b.id)).map((b) => [words(b.id), b.visible, ...b.quad.flat().map(round)])),
    heard: ((composition as { sounds?: { id: string }[] }).sounds ?? []).map((s) => ({ ...s, id: undefined })),
  };
}

test('a composition placed in another takes every picture preset, and moves, plays and sounds as it did', async () => {
  const written =
    ' title="Hello" start={0.5} duration={4} speed={1.5} x={[{ at: 0, value: 0 }, { at: 1, value: 30 }]} anchorX={320} anchorY={180} rotate={8} scale={0.8} label="red"';
  const { dir, tree } = placing(written);
  const before = await played(dir);
  assert.equal(before.heard.length, 1);
  assert.ok(before.seen.flat().some((b) => b[1]));
  for (const p of EFFECT_PRESETS) {
    assert.deepEqual(presetFits(tree.root[0]!.children[0]!, p, tree), { ok: true }, p.id);
    writeTsxNodes(dir, 'compositions/film.tsx', 'card', { edit: 'add', node: { id: 'fx', tag: p.tag, attrs: p.attrs }, inputs: [] });
    const [card] = readTsx(dir, 'compositions/film.tsx').tree.root[0]!.children;
    assert.equal(card!.tag, 'Layer');
    assert.deepEqual(broken(card!), []);
    assert.deepEqual(
      card!.children.map((c) => c.tag),
      ['Card', 'Draw', p.tag, 'Output'],
    );
    // its parameters stay the component's, one named as a switch is too
    assert.deepEqual(Object.keys(card!.children[0]!.attrs).sort(), ['label', 'speed', 'title']);
    assert.deepEqual(await played(dir), before, p.id);
    fs.writeFileSync(path.join(dir, 'compositions/film.tsx'), printTree(tree));
  }
  // what is no component of a file read here takes none
  assert.equal(presetFits({ ...tree.root[0]!.children[0]!, tag: 'Missing' }, EFFECT_PRESETS[0]!, tree).ok, false);
});

schedules(
  'a placed composition with any placement, time and effects is drawn and heard as without them',
  async (_seed, random) => {
    const pick = <T>(of: T[]) => of[Math.floor(random() * of.length)]!;
    const num = (lo: number, hi: number) => +(lo + random() * (hi - lo)).toFixed(2);
    const value = (lo: number, hi: number) =>
      random() < 0.6 ? `{${num(lo, hi)}}` : `{[{ at: 0, value: ${num(lo, hi)} }, { at: ${num(0.5, 2)}, value: ${num(lo, hi)}, ease: "linear" }]}`;
    const may: Record<string, () => string> = {
      start: () => `{${num(0, 2)}}`,
      duration: () => `{${num(1, 4)}}`,
      speed: () => `{${num(0.5, 2)}}`,
      offset: () => `{${num(0, 1)}}`,
      x: () => value(-90, 90),
      y: () => value(-90, 90),
      anchorX: () => value(0, 640),
      anchorY: () => value(0, 360),
      rotate: () => value(-90, 90),
      scale: () => value(0.3, 2),
      scaleX: () => value(-1, 2),
      opacity: () => value(0.2, 1),
      muted: () => '{true}',
      title: () => '"Other"',
    };
    const attrs = Object.entries(may).flatMap(([k, v]) => (random() < 0.5 ? [` ${k}=${v()}`] : []));
    const { dir } = placing(attrs.join(''));
    const before = await played(dir);
    for (let n = 0; n < 3; n++) {
      const p = pick([...EFFECT_PRESETS]);
      writeTsxNodes(dir, 'compositions/film.tsx', 'card', { edit: 'add', node: { id: `fx${n}`, tag: p.tag, attrs: p.attrs }, inputs: [] });
      assert.deepEqual(await played(dir), before, `${attrs.join('')} ${p.id}`);
    }
  },
  12,
);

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
