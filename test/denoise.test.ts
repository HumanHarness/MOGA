// A <Denoise> first in a sound (docs/decisions/media.md#denoise): its noise taken out of the whole file once by
// moga-denoise and kept, then mixed as the sound, so a render and the loudness meter hear it. Uses RNNoise, built into
// the program, so nothing is fetched; needs moga-denoise and moga-gpu built.
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { after } from 'node:test';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { denoiseBinary, denoiseOf, denoiseParam, readyDenoised, untar, wantDenoise } from '../ops/denoise.ts';
import { denoised } from '../ops/denoise-job.ts';
import { holdRenderPlace } from '../ops/proxy-jobs.ts';
import { tmpProject } from './helpers.ts';

const built = fs.existsSync(engineBinary()) && fs.existsSync(denoiseBinary());
const ctx = createContext(tmpProject());
after(() => ctx.renderer.close());
const dir = ctx.project.dir;
const run = (name: string, input: object) => registry.run(name, input, ctx) as Promise<any>;
fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
// steady noise, as a room's or a fan's (pink: white noise is not what RNNoise learned from, and it lowers it far less)
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-f',
  'lavfi',
  '-i',
  'anoisesrc=color=pink:amplitude=0.03:d=4:seed=7',
  '-ac',
  '2',
  '-ar',
  '48000',
  path.join(dir, 'media', 'room.wav'),
]);
const film = (inside = '') => `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={4}>
    <Audio id="voice" src="/media/room.wav">${inside}</Audio>
  </Composition>
);
`;
const level = async () => (await run('measure_loudness', { composition: 'film', elements: ['voice'] })).sounds[0];

test('what a sound asks to be taken out, and how a query names it', () => {
  assert.equal(denoiseOf([{ kind: 'highPass', values: {} }]), null);
  assert.deepEqual(denoiseOf([{ kind: 'denoise', values: {} }]), { model: 'deepFilterNet3', reduce: 100 });
  assert.deepEqual(denoiseOf([{ kind: 'denoise', values: { reduce: 18 }, choice: 'rnnoise' }]), { model: 'rnnoise', reduce: 18 });
  // only first: one after another effect is refused by the format, and never taken out
  assert.equal(
    denoiseOf([
      { kind: 'gate', values: {} },
      { kind: 'denoise', values: {} },
    ]),
    null,
  );
  assert.deepEqual(denoiseParam('rnnoise:24'), { model: 'rnnoise', reduce: 24 });
  assert.equal(denoiseParam('krisp:24'), null);
  assert.equal(denoiseParam('rnnoise:../x'), null);
});

test('the files of a tar archive are read by name', () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-untar-'));
  fs.mkdirSync(path.join(work, 'export'));
  fs.writeFileSync(path.join(work, 'export', 'config.ini'), '[df]\n');
  fs.writeFileSync(path.join(work, 'export', 'enc.onnx'), Buffer.alloc(1300, 7));
  const tar = execFileSync('tar', ['-cf', '-', '-C', work, 'export']);
  const files = new Map(untar(tar).map(([n, b]) => [path.basename(n), b]));
  assert.equal(files.get('config.ini')!.toString(), '[df]\n');
  assert.equal(files.get('enc.onnx')!.length, 1300);
  fs.rmSync(work, { recursive: true, force: true });
});

test(
  'a sound with a Denoise first is mixed with its noise taken out, worked out once',
  { skip: !built && 'moga-denoise or moga-gpu is not built' },
  async () => {
    await run('put_composition', { name: 'film', tsx: film() });
    const plain = await level();
    await run('put_composition', { name: 'film', tsx: film('<Denoise id="clean" model="rnnoise" />') });
    const clean = await level();
    assert.ok(plain.integrated - clean.integrated > 10, JSON.stringify({ plain, clean }));
    const kept = fs
      .readdirSync(path.join(dir, 'out', 'footage'), { recursive: true })
      .map(String)
      .filter((f) => f.endsWith('denoise-rnnoise-100.f32'));
    assert.equal(kept.length, 1);
    // a limit keeps that much of the noise: lowered less
    await run('put_composition', { name: 'film', tsx: film('<Denoise id="clean" model="rnnoise" reduce={3} />') });
    const light = await level();
    assert.ok(light.integrated > clean.integrated + 10 && light.integrated < plain.integrated - 1, JSON.stringify({ plain, light, clean }));
    // a Denoise after another effect is refused, not played as recorded
    await assert.rejects(run('put_composition', { name: 'film', tsx: film('<Gate id="g" /><Denoise id="clean" />') }), /first/);
  },
);

test(
  'a preview plays a sound as recorded while its noise is taken out in the background, then the taken-out one',
  { skip: !built && 'moga-denoise or moga-gpu is not built' },
  async () => {
    const file = path.join(dir, 'media', 'room.wav');
    const d = { model: 'rnnoise' as const, reduce: 40 };
    const first = await readyDenoised(dir, file, d);
    assert.equal(first.ready, false);
    assert.match(first.sound.file, /pcm\.f32$/, 'as recorded meanwhile, as long frame for frame');
    wantDenoise(dir, file, d);
    // the job the preview's ask started: a render asking now waits on it rather than starting another
    const asked = await denoised(dir, file, d, { class: 'asked' });
    assert.match(asked.file, /denoise-rnnoise-40\.f32$/);
    assert.equal(fs.statSync(asked.file).size, fs.statSync(first.sound.file).size);
    const after = await readyDenoised(dir, file, d);
    assert.deepEqual([after.ready, after.sound.file], [true, asked.file]);
  },
);

test("a preview's denoise waits for an export to end, then runs (#3041)", { skip: !built && 'moga-denoise or moga-gpu is not built' }, async () => {
  const file = path.join(dir, 'media', 'room.wav');
  const d = { model: 'rnnoise' as const, reduce: 70 };
  const stop = new AbortController();
  try {
    const exporting = await holdRenderPlace({ signal: stop.signal });
    wantDenoise(dir, file, d);
    // longer than the whole run takes on its own (the test above): it has not started
    await new Promise((r) => setTimeout(r, 3000));
    assert.equal((await readyDenoised(dir, file, d)).ready, false, 'it ran beside the export');
    exporting();
    const limit = Date.now() + 60_000;
    while (!(await readyDenoised(dir, file, d)).ready) {
      assert.ok(Date.now() < limit, 'it never ran once the export ended');
      await new Promise((r) => setTimeout(r, 100));
    }
  } finally {
    stop.abort();
  }
});
