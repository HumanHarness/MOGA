// A composition's loudness measured and brought to a target (docs/decisions/media.md#loudness): normalize_loudness
// writes the one gain that lands its mix on the target on its <Composition>, measure_loudness then reads the mix through
// it on the target and under its ceiling, a render writes the same and reports it, and `off` takes it away. Signals are
// made here with ffmpeg; the mix and the measure are the engine's (moga-gpu --mix). Needs the engine built and ffmpeg.
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { after } from 'node:test';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { tmpProject } from './helpers.ts';

const built = fs.existsSync(engineBinary());
const ctx = createContext(tmpProject());
after(() => ctx.renderer.close());
const dir = ctx.project.dir;
const run = (name: string, input: object) => registry.run(name, input, ctx) as Promise<any>;
fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
// pink noise 20 dB down, and a 1 kHz tone at −30 dBFS for a quiet voice under it
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-f',
  'lavfi',
  '-i',
  'anoisesrc=color=pink:amplitude=0.1:seed=7:d=8:r=48000',
  '-ac',
  '2',
  path.join(dir, 'media', 'bed.wav'),
]);
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=1000:sample_rate=48000:d=8',
  '-af',
  'volume=-30dB',
  '-ac',
  '2',
  path.join(dir, 'media', 'tone.wav'),
]);

const tsx = (attrs = '') => `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={8}${attrs}>
    <Audio id="bed" src="/media/bed.wav" />
    <Audio id="tone" src="/media/tone.wav" />
  </Composition>
);
`;
const file = () => fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8');

test('a composition is brought to its target, heard through its master, and the master taken away', { skip: !built && 'the engine is not built' }, async () => {
  await run('put_composition', { name: 'film', tsx: tsx() });
  const raw = await run('measure_loudness', { composition: 'film' });
  assert.ok(raw.integrated < -20 && !raw.silent, JSON.stringify(raw));
  assert.equal(raw.drift, undefined);

  const n = await run('normalize_loudness', { composition: 'film', preset: 'streaming' });
  assert.equal(n.loudness, -14);
  assert.equal(n.truePeak, -1);
  assert.ok(Math.abs(n.gain - (-14 - raw.integrated)) < 1.5, JSON.stringify(n));
  assert.ok(Math.abs(n.after.integrated + 14) <= 0.5 && n.after.truePeak <= -1, JSON.stringify(n));
  // what it reached is written, so a capped gain does not read as drift later
  assert.equal(Number(/loudness=\{(-?[\d.]+)\}/.exec(file())?.[1]), Math.round(n.after.integrated * 10) / 10);
  assert.match(file(), /truePeak=\{-1\}/);
  assert.match(file(), /loudnessGain=\{[\d.]+\}/);

  // measured again, through the master written: on the target, under the ceiling, no drift
  const m = await run('measure_loudness', { composition: 'film' });
  assert.ok(Math.abs(m.integrated + 14) <= 0.5 && m.truePeak <= -1, JSON.stringify(m));
  assert.ok(Math.abs(m.drift) <= 0.5 && !m.note, JSON.stringify(m));
  // the mix as it is, without the master, is as before
  assert.equal((await run('measure_loudness', { composition: 'film', raw: true })).integrated, raw.integrated);

  // a render writes what was measured, and says so
  const out = path.join(dir, 'out', 'film.mp4');
  const r = await run('render', { composition: 'film', out, quality: 'final' });
  const v = Array.isArray(r) ? r[0] : r;
  assert.ok(Math.abs(v.sound.loudness.integrated + 14) <= 0.5, JSON.stringify(v.sound));
  assert.equal(v.sound.warning, undefined);

  // one sound made louder: the mix has moved, and measure says to normalize again
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), file().replace('id="tone" src="/media/tone.wav"', 'id="tone" src="/media/tone.wav" volume={8}'));
  const moved = await run('measure_loudness', { composition: 'film' });
  assert.ok(moved.drift > 1 && /normalize_loudness again/.test(moved.note), JSON.stringify(moved));

  await run('normalize_loudness', { composition: 'film', off: true });
  assert.doesNotMatch(file(), /loudness|truePeak/);
});

test('a silent composition is not normalized', { skip: !built && 'the engine is not built' }, async () => {
  await run('put_composition', {
    name: 'quiet',
    tsx: tsx()
      .replace('id="film"', 'id="quiet"')
      .replace(/ +<Audio[^\n]+\n/g, ''),
  });
  assert.equal((await run('measure_loudness', { composition: 'quiet' })).silent, true);
  await assert.rejects(run('normalize_loudness', { composition: 'quiet' }), /silent/);
});

test(
  'each sound named is brought to the target alone by its volume, keys scaled, and again changes nothing',
  { skip: !built && 'the engine is not built' },
  async () => {
    await run('put_composition', {
      name: 'film',
      tsx: `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={8}>
    <Audio id="bed" src="/media/bed.wav" volume={0.5} />
    <Audio id="tone" src="/media/tone.wav" volume={[{ at: 0, value: 0.25 }, { at: 4, value: 0.5 }]} />
  </Composition>
);
`,
    });
    // the bed is brought down, the quiet tone (ffmpeg's sine is −18 dBFS, then −30 dB) up
    const n = await run('normalize_loudness', { composition: 'film', elements: ['bed', 'tone'], loudness: -40, truePeak: -1 });
    assert.equal(n.sounds.length, 2);
    const m = await run('measure_loudness', { composition: 'film', elements: ['bed', 'tone'] });
    for (const s of m.sounds) assert.ok(Math.abs(s.integrated + 40) <= 0.3, JSON.stringify(m));
    // the keys keep their shape: both scaled by the one gain
    const keys = [.../tone[\s\S]*?value: ([\d.]+)[\s\S]*?value: ([\d.]+)/.exec(file())!].slice(1).map(Number);
    assert.ok(Math.abs(keys[1]! / keys[0]! - 2) < 0.01, file());
    assert.equal(n.sounds.find((s: any) => s.element === 'tone').volume, 'keyed');
    // the master is not touched
    assert.doesNotMatch(file(), /loudnessGain/);
    const again = await run('normalize_loudness', { composition: 'film', elements: ['bed', 'tone'], loudness: -40, truePeak: -1 });
    for (const s of again.sounds) assert.ok(Math.abs(s.gain) <= 0.3, JSON.stringify(again));

    // a gain its true peak would pass is held at the ceiling, and says so
    const loud = await run('normalize_loudness', { composition: 'film', elements: ['bed'], loudness: -24, truePeak: -20 });
    assert.ok(loud.sounds[0].after.truePeak <= -20 && loud.sounds[0].note, JSON.stringify(loud));
    await assert.rejects(run('measure_loudness', { composition: 'film', elements: ['nothing'] }), /nothing/);
  },
);
