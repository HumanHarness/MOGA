// The sounds the palette's sound effect cards play (VeReach, 2026-12-20: hear what an effect does on a test sound): one
// sample (examples/sample/media/music.mp3, CC0), mixed by MOGA's own engine (`moga-gpu --mix`, the mixer a render
// uses) as it is and with each voice changer (core/voice-presets.ts) and each sound effect's card
// (core/sound-presets.ts), with the values the Studio adds it with. Written to studio/presets/sounds/<id>.m4a with index.ts, which imports
// them, and previews.json, the values each was mixed with; test/effect-presets.test.ts fails when one changes and its
// sound was not mixed again. Run after changing a voice changer or an effect's defaults (needs a built moga-gpu, or
// MOGA_GPU, and ffmpeg):
//   node scripts/sound-previews.ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { SOUND_EFFECT_PRESETS } from '../core/sound-presets.ts';
import { VOICE_PRESETS } from '../core/voice-presets.ts';
import type { SoundEffectKind } from '../core/sound-effect.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { ffmpeg } from '../ops/ffmpeg.ts';
import { soundEffectKinds } from '../ops/tsx-compile.ts';

const ROOT = path.join(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'studio/presets/sounds');
const SAMPLE = path.join(ROOT, 'examples/sample/media/music.mp3');
/** Where in the sample, and how long, in seconds: a few bars with a beat and a tune. */
const FROM = 6;
const SECONDS = 5;
const RATE = 48_000;

type Mixed = { kind: string; values: Record<string, number> };
/** A preview's id: a voice changer's `voice-<id>`, an effect's `effect-<Tag>`. */
export type SoundPreview = { id: string; effects: Mixed[] };

const lower = (tag: string) => tag[0]!.toLowerCase() + tag.slice(1);
/** An effect with its defaults, then the values given. */
const withDefaults = (kinds: SoundEffectKind[], tag: string, values: Record<string, number> = {}): Mixed => {
  const k = kinds.find((x) => x.tag === tag);
  if (!k) throw new Error(`no sound effect <${tag}>`);
  return { kind: lower(tag), values: { ...Object.fromEntries(k.params.map((p) => [p.id, p.defaultValue as number])), ...values } };
};

/** Every preview, as mixed. */
export function soundPreviews(kinds: SoundEffectKind[]): SoundPreview[] {
  return [
    ...VOICE_PRESETS.map((p) => ({ id: `voice-${p.id}`, effects: p.effects.map((e) => withDefaults(kinds, e.effect, e.values)) })),
    ...SOUND_EFFECT_PRESETS.map((e) => ({ id: `effect-${e.effect}`, effects: [withDefaults(kinds, e.effect, e.values)] })),
  ];
}

/** What a preview was mixed with, to tell a sound mixed from older values. */
export const mixedWith = (p: SoundPreview) =>
  p.effects
    .map(
      (e) =>
        `${e.kind}(${Object.entries(e.values)
          .map(([k, v]) => `${k}=${v}`)
          .join(' ')})`,
    )
    .join(' ');

const camel = (id: string) => id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

function encode(pcm: string, out: string) {
  execFileSync(ffmpeg(), [
    '-y',
    '-v',
    'error',
    '-f',
    'f32le',
    '-ar',
    String(RATE),
    '-ac',
    '2',
    '-i',
    pcm,
    '-c:a',
    'aac',
    '-b:a',
    '64k',
    '-movflags',
    '+faststart',
    out,
  ]);
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sound-previews-'));
  fs.mkdirSync(OUT, { recursive: true });
  // the sample's few seconds as the mixer reads a file: 32-bit floats, two channels, 48 kHz
  const src = path.join(dir, 'sample.f32');
  execFileSync(ffmpeg(), ['-y', '-v', 'error', '-ss', String(FROM), '-t', String(SECONDS), '-i', SAMPLE, '-f', 'f32le', '-ar', String(RATE), '-ac', '2', src]);
  const mix = (id: string, effects: Mixed[]) => {
    const spec = path.join(dir, `${id}.json`);
    const pcm = path.join(dir, `${id}.f32`);
    // a short fade at each end, so a card's sound starts and stops without a click
    fs.writeFileSync(spec, JSON.stringify({ sounds: [{ src, at: 0, dur: SECONDS, fadeIn: 0.05, fadeOut: 0.3, effects }], from: 0, len: SECONDS }));
    execFileSync(engineBinary(), ['--mix', spec, pcm], { stdio: ['ignore', 'ignore', 'inherit'] });
    encode(pcm, path.join(OUT, `${id}.m4a`));
    console.log(`${id}: ${fs.statSync(path.join(OUT, `${id}.m4a`)).size} bytes`);
  };
  mix('original', []);
  const previews = soundPreviews(await soundEffectKinds());
  for (const p of previews) mix(p.id, p.effects);
  fs.writeFileSync(path.join(OUT, 'previews.json'), JSON.stringify(Object.fromEntries(previews.map((p) => [p.id, mixedWith(p)])), null, 2) + '\n');
  const all = ['original', ...previews.map((p) => p.id)];
  fs.writeFileSync(
    path.join(OUT, 'index.ts'),
    [
      '// Written by scripts/sound-previews.ts; do not edit. One sample (examples/sample/media/music.mp3, CC0) mixed by the',
      "// engine as it is and with each voice changer and sound effect (the palette's sound effect cards).",
      ...all.map((id) => `import ${camel(id)} from './${id}.m4a';`),
      '',
      "/** Each sound's address (for `AudioPlayer`): `original`, then `voice-<id>` and `effect-<Tag>`. */",
      'export const SOUND_PREVIEWS: Record<string, string> = {',
      ...all.map((id) => `  '${id}': ${camel(id)},`),
      '};',
      '',
    ].join('\n'),
  );
  fs.rmSync(dir, { recursive: true, force: true });
}

if (import.meta.main) await main();
