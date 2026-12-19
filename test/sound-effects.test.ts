// A sound's own effects (docs/decisions/media.md#sound-effects): nodes inside an <Audio> run on its samples in the
// mix a render writes (the engine's, moga-gpu --mix), and the browser stage hands such a sound to its engine to mix,
// as it does one at another speed, so it hears the same. Signals are made with ffmpeg; needs the engine built.
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { after } from 'node:test';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { voices } from '../runtime/sound.ts';
import { tmpProject } from './helpers.ts';

const built = fs.existsSync(engineBinary());
const ctx = createContext(tmpProject());
after(() => ctx.renderer.close());
const dir = ctx.project.dir;
const run = (name: string, input: object) => registry.run(name, input, ctx) as Promise<any>;
fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
// a 60 Hz hum under a quieter 1 kHz tone
execFileSync(
  'ffmpeg',
  [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=60:sample_rate=48000:d=6',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=1000:sample_rate=48000:d=6',
  ].concat(['-filter_complex', '[0][1]amix=inputs=2:normalize=0,volume=4', '-ac', '2', path.join(dir, 'media', 'hum.wav')]),
);

const film = (inside = '') => `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={6}>
    <Audio id="voice" src="/media/hum.wav">${inside}</Audio>
  </Composition>
);
`;
const level = async () => (await run('measure_loudness', { composition: 'film', elements: ['voice'] })).sounds[0];

test('a high-pass inside a sound takes its hum away in the mix, and a gain after it is heard', { skip: !built && 'the engine is not built' }, async () => {
  await run('put_composition', { name: 'film', tsx: film() });
  const plain = await level();
  await run('put_composition', { name: 'film', tsx: film('<HighPass id="cut" frequency={300} slope={24} />') });
  const cut = await level();
  // the 60 Hz half of it gone: its peaks halved, and quieter (by less, as loudness weighs a low hum lightly)
  assert.ok(cut.truePeak < plain.truePeak - 4, JSON.stringify({ plain, cut }));
  assert.ok(plain.integrated - cut.integrated > 1, JSON.stringify({ plain, cut }));
  await run('put_composition', {
    name: 'film',
    tsx: film('<HighPass id="cut" frequency={300} slope={24} /><Eq id="up" shape="peak" frequency={1000} gain={6} q={1} />'),
  });
  const up = await level();
  assert.ok(Math.abs(up.integrated - cut.integrated - 6) < 0.5, JSON.stringify({ cut, up }));
});

test('a value out of its range, or a value its effect does not take, is refused when the composition is written', async () => {
  await assert.rejects(run('put_composition', { name: 'bad', tsx: film('<HighPass id="x" frequency={9000} />').replace('film', 'bad') }), /frequency/);
  await assert.rejects(run('put_composition', { name: 'bad', tsx: film('<Gate id="x" ratio={4} />').replace('film', 'bad') }), /ratio/);
});

test('the browser stage hands a sound with effects to its engine to mix, from where it is heard', () => {
  const effects = [{ kind: 'highPass', values: { frequency: 100 } }];
  const [v] = voices(
    [{ src: 'a.wav', at: 2, in: 1, dur: 4, effects }],
    3,
    (s) => s,
    () => 'stream',
  );
  assert.deepEqual(v!.mixed?.effects, effects);
  assert.equal(v!.stream, undefined, 'not read by window from the server, which knows nothing of its effects');
  // on the film's clock from its `at`, as a sound at another speed is
  assert.equal(v!.skip, 1);
  const [plain] = voices(
    [{ src: 'a.wav', at: 2, in: 1, dur: 4 }],
    3,
    (s) => s,
    () => 'stream',
  );
  assert.equal(plain!.mixed, undefined);
  assert.equal(plain!.skip, 2);
  // a room rings on past the sound's end, and the engine's mix of it is played that much longer
  const [room] = voices([{ src: 'a.wav', at: 2, dur: 4, effects: [{ kind: 'reverb', values: {} }], tail: 2.5 }], 3, (s) => s);
  assert.equal(room!.len, 3 + 2.5);
});

test(
  'an agent lists the effects with their values, puts one on a sound, and keys one of its values',
  { skip: !built && 'the engine is not built' },
  async () => {
    const { effects } = await run('list_sound_effects', {});
    const comp = effects.find((k: any) => k.tag === 'Compressor');
    assert.deepEqual(
      comp.params.find((p: any) => p.id === 'ratio'),
      { id: 'ratio', label: 'Ratio', type: 'float', minValue: 1, maxValue: 20, defaultValue: 3, units: ':1', keys: true },
    );
    assert.deepEqual(effects.find((k: any) => k.tag === 'Eq').choice.values, ['peak', 'lowShelf', 'highShelf', 'notch']);

    await run('put_composition', { name: 'film', tsx: film() });
    const plain = await level();
    const added = await run('add_sound_effect', { composition: 'film', element: 'voice', effect: 'HighPass', values: { frequency: 300, slope: 24 } });
    assert.equal(added.effect.id, 'highPass');
    const cut = await level();
    assert.ok(cut.truePeak < plain.truePeak - 4, JSON.stringify({ plain, cut }));
    // keyed: open (20 Hz) for the first three seconds, then cutting at 300 Hz
    await run('set_param', { composition: 'film', element: 'highPass', name: 'frequency', t: 0, value: 20 });
    await run('set_param', { composition: 'film', element: 'highPass', name: 'frequency', t: 3, value: 20 });
    await run('set_param', { composition: 'film', element: 'highPass', name: 'frequency', t: 3.1, value: 300 });
    const tsx = fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8');
    assert.match(tsx, /<HighPass id="highPass" frequency=\{\[/, tsx);
    const keyed = await level();
    assert.ok(keyed.truePeak > cut.truePeak + 3, JSON.stringify({ cut, keyed }));

    // a panel reads every value the effect turns, the ones not written at their defaults, with range and unit
    await run('add_sound_effect', { composition: 'film', element: 'voice', effect: 'Eq', values: { gain: 4 } });
    const eq = await run('element_params', { composition: 'film', element: 'eq' });
    const byName = Object.fromEntries(eq.params.map((p: any) => [p.name, p]));
    assert.equal(byName.gain.value, 4);
    assert.equal(byName.gain.unit, 'dB');
    assert.deepEqual([byName.frequency.value, byName.frequency.min, byName.frequency.max, byName.frequency.keyable], [1000, 20, 20000, true]);
    assert.deepEqual([byName.shape.type, byName.shape.value, byName.shape.options], ['choice', 'peak', ['peak', 'lowShelf', 'highShelf', 'notch']]);

    await assert.rejects(run('add_sound_effect', { composition: 'film', element: 'voice', effect: 'Gate', values: { ratio: 4 } }), /ratio/);
    await assert.rejects(run('add_sound_effect', { composition: 'film', element: 'voice', effect: 'HighPass', values: { frequency: 9000 } }), /frequency/);
  },
);

test('a voice changer is put on a sound as any effect and heard in the mix', { skip: !built && 'the engine is not built' }, async () => {
  await run('put_composition', { name: 'film', tsx: film() });
  const plain = await level();
  // higher, its speed and loudness kept
  await run('put_composition', { name: 'film', tsx: film('<PitchShift id="up" semitones={7} />') });
  const up = await level();
  assert.ok(Math.abs(up.integrated - plain.integrated) < 3, JSON.stringify({ plain, up }));
  // a megaphone: the band a horn passes, driven into a clip, so its peaks flatten
  await run('put_composition', { name: 'film', tsx: film() });
  for (const [effect, values] of [
    ['HighPass', { frequency: 600, slope: 24 }],
    ['LowPass', { frequency: 4000, slope: 24 }],
    ['Distortion', { drive: 30 }],
  ] as const)
    await run('add_sound_effect', { composition: 'film', element: 'voice', effect, values });
  const horn = await level();
  assert.ok(horn.truePeak < plain.truePeak - 3, JSON.stringify({ plain, horn }));
  await assert.rejects(run('add_sound_effect', { composition: 'film', element: 'voice', effect: 'PitchShift', values: { semitones: 30 } }), /semitones/);
});

test('a voice changer is put on by name in one edit, its effects in order, each tuned and keyed afterwards as any effect', async () => {
  await run('put_composition', {
    name: 'film',
    tsx: film('<HighPass id="clean" frequency={80} />'),
  });
  const put = await run('add_voice_preset', {
    composition: 'film',
    element: 'voice',
    preset: 'telephone',
  });
  assert.deepEqual(
    put.effects.map((e: any) => [e.tag, e.attrs]),
    [
      ['HighPass', { frequency: '{400}', slope: '{24}' }],
      ['LowPass', { frequency: '{3200}', slope: '{24}' }],
      ['Distortion', { drive: '{8}' }],
    ],
  );
  // after what the sound held, under ids of their own, and the file's new text answered as read_tsx answers it
  assert.deepEqual(
    put.tree.root[0].children.find((c: any) => c.id === 'voice').children.map((c: any) => c.id),
    ['clean', 'highPass', 'lowPass', 'distortion'],
  );
  assert.match(put.text, /<Distortion id="distortion" drive=\{8\} \/>/);
  await run('set_param', {
    composition: 'film',
    element: 'distortion',
    name: 'drive',
    t: 0,
    value: 0,
  });
  await run('set_param', {
    composition: 'film',
    element: 'distortion',
    name: 'drive',
    t: 2,
    value: 20,
  });
  assert.match(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8'), /drive=\{\[/);
  await assert.rejects(
    run('add_voice_preset', {
      composition: 'film',
      element: 'voice',
      preset: 'alien',
    }),
    /preset/,
  );
});
