// The pictures the palette's effect cards show (VeReach, 2026-12-20: a person sees what an effect does, before and
// after, not only its name): one sample picture, drawn by MOGA's own engine with each preset of core/effect-presets.ts
// added the way the Studio adds it (core/node-edits.ts addNode), and the card's picture cut in two: the left half as it
// was, the right half with the effect. Written to studio/presets/effects/<id>.webp with index.ts, which imports them,
// and previews.json, the values each was drawn with; test/effect-presets.test.ts fails when a preset changes and its
// picture was not drawn again. Run after changing a preset (needs a built moga-gpu, or MOGA_GPU):
//   node scripts/effect-previews.ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { EFFECT_PRESETS, type EffectPreset } from '../core/effect-presets.ts';
import { addNode } from '../core/node-edits.ts';
import { printTree, type TsxEl } from '../core/tsx-tree.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { readPng, shrink } from '../ops/png-work.ts';
import { encodeWebp } from '../ops/webp.ts';

const ROOT = path.join(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'studio/presets/effects');
/** A card's picture is about 190 points wide; twice that for a sharp screen. */
const WIDTH = 384;
const QUALITY = 82;

/** The sample: a small landscape card on a mid grey, so a shadow and a glow show around it, and a look shows on its
 * light greys, blue, green and warm colours. The card is a layer with a chain from Draw to Output, as any layer the Studio adds effects to. */
export const SAMPLE = `export default (
  <Composition id="sample" background="#6b7184" duration={1} fps={30} height={360} width={640}>
    <Layer id="card" x={320} y={180}>
      <Rect id="sky" w={440} h={250} radius={28} fill="linear-gradient(180deg, #8fc3f2 0%, #eef0f4 55%, #ffc48a 100%)" />
      <Ellipse id="sun" w={92} h={92} x={90} y={-36} fill="#ffcf4d" />
      <Rect id="edge" w={440} h={250} radius={28} />
      <Path id="hills" d="M -220 130 L -220 50 C -130 -20 -60 10 -10 34 C 60 -12 140 0 220 56 L 220 130 Z" />
      <Intersect id="land" in={[ref('edge'), ref('hills')]} fill="#3f7a5a" />
      <Text id="word" text="MOGA" size={60} x={-92} y={-46} color="#20304f" />
      <Draw id="card-draw" in={[ref('sky'), ref('sun'), ref('land'), ref('word')]} />
      <Output id="card-out" in={ref('card-draw')} />
    </Layer>
  </Composition>
);
`;

/** The sample with a preset added to its layer, as the Studio writes it. */
export function withPreset(p: EffectPreset | null): string {
  if (!p) return SAMPLE;
  const tree = parseTsx(SAMPLE);
  const root = tree.root[0]!;
  const layer = root.children.find((c) => c.id === 'card')!;
  const w = addNode(layer, { id: 'fx', tag: p.tag, attrs: p.attrs });
  if (!w.ok) throw new Error(`${p.id}: ${w.why}`);
  const children: TsxEl[] = root.children.map((c) => (c.id === 'card' ? w.layer : c));
  return printTree({ ...tree, root: [{ ...root, children }] });
}

/** What a preset was drawn with, to tell a picture drawn from older values. */
export const drawnWith = (p: EffectPreset) =>
  `${p.tag} ${Object.entries(p.attrs)
    .map(([k, v]) => `${k}=${v}`)
    .join(' ')}`;

const camel = (id: string) => id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

async function draw(src: string, dir: string): Promise<{ width: number; height: number; data: Uint8Array }> {
  const file = path.join(dir, 'sample.tsx');
  fs.writeFileSync(file, src);
  const out = path.join(dir, 'out');
  fs.rmSync(out, { recursive: true, force: true });
  execFileSync(engineBinary(), ['--source', file, '--from', '0', '--to', '0', '--out', out], { stdio: ['ignore', 'ignore', 'inherit'] });
  return readPng(new Uint8Array(fs.readFileSync(path.join(out, '00000.png'))));
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'effect-previews-'));
  fs.mkdirSync(OUT, { recursive: true });
  const before = await draw(SAMPLE, dir);
  const { width, height } = before;
  const half = Math.round(width / 2);
  const drawn: Record<string, string> = {};
  for (const p of EFFECT_PRESETS) {
    const after = await draw(withPreset(p), dir);
    // the left half before, the right half after, a thin light line between them
    const px = new Uint8Array(before.data);
    for (let y = 0; y < height; y++) {
      const row = y * width * 4;
      px.set(after.data.subarray(row + half * 4, row + width * 4), row + half * 4);
      for (let x = half - 1; x <= half; x++) px.set([255, 255, 255, 230], row + x * 4);
    }
    const small = shrink({ width, height, data: px }, WIDTH);
    const webp = await encodeWebp(small.data, small.width, small.height, QUALITY);
    fs.writeFileSync(path.join(OUT, `${p.id}.webp`), webp);
    drawn[p.id] = drawnWith(p);
    console.log(`${p.id}: ${webp.length} bytes`);
  }
  fs.writeFileSync(path.join(OUT, 'previews.json'), JSON.stringify(drawn, null, 2) + '\n');
  const index = [
    '// Written by scripts/effect-previews.ts; do not edit. Each preset of core/effect-presets.ts drawn on one sample',
    "// picture, its left half before and its right half after (the palette's effect cards, studio/features/palette-effects.ts).",
    "import type { ImageAsset } from 'nsh';",
    ...EFFECT_PRESETS.map((p) => `import ${camel(p.id)} from './${p.id}.webp';`),
    '',
    'export const EFFECT_PREVIEWS: Record<string, ImageAsset> = {',
    ...EFFECT_PRESETS.map((p) => `  '${p.id}': ${camel(p.id)},`),
    '};',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(OUT, 'index.ts'), index);
  fs.rmSync(dir, { recursive: true, force: true });
}

if (import.meta.main) await main();
