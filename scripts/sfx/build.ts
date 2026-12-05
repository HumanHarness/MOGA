// Builds MOGA's sound-effects library: renders every recipe (scripts/sfx/recipes/) at 48 kHz, writes each as a 24-bit
// stereo WAV and an Ogg Opus beside it at the item's path under out/ (out/sfx/<category>/<name>.ogg), the catalogue
// out/sfx/sounds.json, and a listening page out/sfx/index.html that works opened from disk. Prints each sound's
// duration, peak and RMS, and flags any that is silent, too hot, too long or not what its description says.
//   node scripts/sfx/build.ts [--only <category>]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ffmpeg } from '../../ops/ffmpeg.ts';
import { CATEGORIES } from './recipe.ts';
import { RECIPES } from './recipes/index.ts';
import { dbToGain, dc, gainToDb, loudest, peak, rms, wav } from './synth.ts';
import { type Sound, page } from './page.ts';

const SR = 48000;
const ROOT = path.resolve(import.meta.dirname, '../..');
const OUT = path.join(ROOT, 'out');
const PEAKS = 120;
const OGG_PEAK = -0.5;

/** The peak of an encoded file as a player decodes it (dBFS). */
function decodedPeak(bin: string, file: string): number {
  const out = spawnSync(bin, ['-v', 'info', '-i', file, '-af', 'astats=metadata=0:measure_perchannel=none', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /Peak level dB: (-?[\d.]+|-inf)/.exec(out.stderr);
  return m && m[1] !== '-inf' ? Number(m[1]) : -Infinity;
}

/** Peak magnitude in `bins` equal slices, both channels together, 0..1 of the sound's peak (the waveform). */
function peaks(x: Float32Array[], bins = PEAKS): number[] {
  const n = x[0].length;
  const p = peak(x) || 1;
  const out: number[] = [];
  for (let b = 0; b < bins; b++) {
    let m = 0;
    for (const ch of x) for (let i = Math.floor((b * n) / bins); i < Math.floor(((b + 1) * n) / bins); i++) m = Math.max(m, Math.abs(ch[i]));
    out.push(Math.round((m / p) * 100) / 100);
  }
  return out;
}

function main(): void {
  const args = process.argv.slice(2);
  const i = args.indexOf('--only');
  const only = i >= 0 ? args[i + 1] : undefined;
  if (only && !(only in CATEGORIES)) throw new Error(`--only takes one of: ${Object.keys(CATEGORIES).join(', ')}`);
  const recipes = RECIPES.filter((r) => !only || r.category === only);
  const bin = ffmpeg();
  const sounds: (Sound & { peaks: number[]; bytes: number })[] = [];
  const rows: string[] = [];
  const warnings: string[] = [];
  for (const r of recipes) {
    const x = r.render(SR);
    const duration = Math.round((x[0].length / SR) * 1000) / 1000;
    const ogg = path.join(OUT, r.name);
    const wavFile = ogg.replace(/\.ogg$/, '.wav');
    fs.mkdirSync(path.dirname(ogg), { recursive: true });
    // Opus can overshoot the source's peak on sharp transients: turn both files down until the decoded peak is under
    // OGG_PEAK dBFS, so what a player decodes never clips either
    for (let pass = 0; ; pass++) {
      fs.writeFileSync(wavFile, wav(x, SR));
      const enc = spawnSync(bin, ['-y', '-v', 'error', '-i', wavFile, '-c:a', 'libopus', '-b:a', '96k', '-vbr', 'on', '-application', 'audio', ogg]);
      if (enc.status !== 0) throw new Error(`ffmpeg failed on ${r.name}: ${enc.stderr}`);
      const over = decodedPeak(bin, ogg) - OGG_PEAK;
      if (over <= 0 || pass === 3) break;
      const g = dbToGain(-over - 0.1);
      for (const ch of x) for (let k = 0; k < ch.length; k++) ch[k] *= g;
    }
    const bytes = fs.statSync(ogg).size;
    const pk = gainToDb(peak(x));
    const level = gainToDb(rms(x));
    const loud = gainToDb(loudest(x, SR));
    const said = Number(/(\d+(?:\.\d+)?) s\b/.exec(r.description.en)?.[1]);
    if (loud < -30) warnings.push(`${r.name}: nearly silent (loudest 100 ms ${loud.toFixed(1)} dBFS RMS)`);
    if (pk > -0.9) warnings.push(`${r.name}: peak ${pk.toFixed(2)} dBFS`);
    if (Math.abs(dc(x)) > 1e-3) warnings.push(`${r.name}: DC offset ${dc(x).toFixed(4)}`);
    if (said && Math.abs(duration - said) > Math.max(0.05, said * 0.2)) warnings.push(`${r.name}: is ${duration} s, its description says ${said} s`);
    rows.push(
      `${r.name.padEnd(52)} ${duration.toFixed(3).padStart(6)} s  peak ${pk.toFixed(2).padStart(6)}  rms ${level.toFixed(1).padStart(6)}  loudest ${loud.toFixed(1).padStart(6)} dBFS  ${(bytes / 1024).toFixed(1).padStart(6)} KB`,
    );
    sounds.push({
      name: r.name,
      category: r.category,
      title: r.title,
      description: r.description,
      tags: r.tags,
      duration,
      credit: { author: 'MOGA', license: 'CC0-1.0' },
      peaks: peaks(x),
      bytes,
    });
  }
  const dir = path.join(OUT, 'sfx');
  fs.mkdirSync(dir, { recursive: true });
  const catalogue: Sound[] = sounds.map(({ peaks: _p, bytes: _b, ...s }) => s);
  fs.writeFileSync(path.join(dir, 'sounds.json'), JSON.stringify(catalogue, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'index.html'), page(sounds));
  console.log(rows.join('\n'));
  const total = sounds.reduce((s, x) => s + x.bytes, 0);
  console.log(`\n${sounds.length} sounds, ${(total / 1024).toFixed(0)} KB of .ogg → ${path.relative(ROOT, dir)}/`);
  if (warnings.length) {
    console.log(`\n${warnings.length} to look at:\n  ${warnings.join('\n  ')}`);
    process.exitCode = 1;
  }
}

main();
