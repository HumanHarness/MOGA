// The web version takes a sound's noise out as the desktop does (docs/decisions/media.md#denoise): the tab decodes the
// sound into browser storage (web/src/sound-decode.ts), its preview plays it as recorded while the denoiser's Wasm build
// works it out in a worker of its own (web/src/denoise-job.ts), then the denoised one; and those samples are what
// moga-denoise gives on the desktop for the same sound, to float rounding. Its export mixes them too.
// Builds the tab like web-engine-draw.test.ts (MOGA_WEB_DIST reuses one built with engine/pkg and engine/denoise/pkg).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium, type Page } from 'playwright';
import { ffmpeg } from '../ops/ffmpeg.ts';
import { denoiseBinary } from '../ops/denoise.ts';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-denoise-'));
after(() => !process.env.MOGA_KEEP && fs.rmSync(tmp, { recursive: true, force: true }));

// four seconds of steady noise with a tone over its last three, at the mixer's 48 kHz, so neither side resamples it
const noisy = path.join(tmp, 'noisy.wav');
spawnSync(ffmpeg(), [
  '-y',
  '-v',
  'error',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=300:sample_rate=48000:duration=3',
  '-f',
  'lavfi',
  '-i',
  'anoisesrc=color=pink:amplitude=0.08:sample_rate=48000:duration=4:seed=7',
  '-filter_complex',
  '[0]adelay=1000:all=1[t];[t][1]amix=inputs=2:normalize=0:duration=longest',
  '-ac',
  '2',
  '-c:a',
  'pcm_s16le',
  noisy,
]);

const film = `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={4} background="#000">
    <Audio id="voice" src="media/noisy.wav">
      <Denoise id="clean" model="rnnoise" />
    </Audio>
  </Composition>
);
`;

const ready =
  fs.existsSync(path.join(repo, 'engine/pkg/moga_gpu_bg.wasm')) &&
  fs.existsSync(path.join(repo, 'engine/denoise/pkg/moga_denoise_bg.wasm')) &&
  fs.existsSync(denoiseBinary());
test(
  'the tab takes a sound’s noise out in the background, as moga-denoise does on the desktop',
  { skip: !ready && 'needs engine/pkg, engine/denoise/pkg and moga-denoise built', timeout: 600_000 },
  async () => {
    const real = process.env.MOGA_WEB_DIST;
    const dist = real ? path.resolve(real) : path.join(tmp, 'dist');
    if (!real) {
      const app = path.join(tmp, 'studio', 'stand-in');
      fs.mkdirSync(app, { recursive: true });
      fs.writeFileSync(
        path.join(app, 'index.html'),
        '<!doctype html><html lang="en"><head><title>stand-in</title></head><body><script type="module" src="nsh-start.0123456789abcdef.js"></script></body></html>',
      );
      fs.writeFileSync(path.join(app, 'nsh-start.0123456789abcdef.js'), '');
      process.env.MOGA_WEB_STUDIO = path.join(tmp, 'studio');
      await build({ configFile: path.join(repo, 'web/vite.config.ts'), logLevel: 'error', build: { outDir: dist } });
    }
    // the denoiser is in the site under its own bytes' name, apart from the engine
    const denoiseDir = fs.readdirSync(path.join(dist, 'denoise'));
    assert.equal(denoiseDir.length, 1);
    assert.deepEqual(fs.readdirSync(path.join(dist, 'denoise', denoiseDir[0]!)).sort(), ['moga_denoise.js', 'moga_denoise_bg.wasm']);
    const server = await preview({
      configFile: path.join(repo, 'web/vite.config.ts'),
      logLevel: 'error',
      build: { outDir: dist },
      preview: { port: 0, host: '127.0.0.1' },
    });
    const browser = await chromium.launch({
      ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
      // the export draws its picture with the engine, over SwiftShader's WebGPU
      args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist'],
    });
    try {
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(server.resolvedUrls!.local[0]!);
      await started(page);
      const r = await op(page, 'import_file', { name: 'noisy.wav', data: fs.readFileSync(noisy).toString('base64') });
      assert.ok(r.ok, JSON.stringify(r));
      const put = await op(page, 'put_composition', { name: 'film', tsx: film });
      assert.ok(put.ok, JSON.stringify(put).slice(0, 600));

      // the desktop's side: the same sound conformed by ffmpeg, its noise taken out by moga-denoise
      const pcm = path.join(tmp, 'pcm.f32');
      const conform = spawnSync(ffmpeg(), ['-v', 'error', '-y', '-i', noisy, '-vn', '-ac', '2', '-ar', '48000', '-f', 'f32le', pcm]);
      assert.equal(conform.status, 0, conform.stderr?.toString());
      const clean = path.join(tmp, 'clean.f32');
      const run = spawnSync(denoiseBinary(), ['rnnoise', '100', pcm, clean], { encoding: 'utf8' });
      assert.equal(run.status, 0, run.stderr);

      // the preview first hears the sound as recorded, which the tab decoded as ffmpeg does
      const first = await sound(page);
      assert.equal(first.making, true);
      assert.ok(below(first.samples, floats(pcm)) < -90, `decoded: ${below(first.samples, floats(pcm))} dB from ffmpeg's`);
      // then, once worked out, without the noise: moga-denoise's samples, to float rounding
      let got = first;
      for (let i = 0; got.making; i++) {
        assert.ok(i < 300, 'the noise was never taken out');
        await page.waitForTimeout(200);
        got = await sound(page);
      }
      const db = below(got.samples, floats(clean));
      assert.ok(db < -90, `denoised: ${db} dB from moga-denoise's`);
      // the noise alone, before the tone: well down
      const alone = (x: Float32Array) => rms(x.subarray(4800, 48_000 * 2 * 0.9));
      const lowered = 20 * Math.log10(alone(floats(pcm)) / alone(got.samples));
      assert.ok(lowered > 6, `the noise was lowered ${lowered} dB`);

      // its export mixes the denoised samples too
      const rendered = await op(page, 'render', { composition: 'film', quality: 'final', out: 'out/film.mp4' });
      assert.ok(rendered.ok, JSON.stringify(rendered).slice(0, 600));
      const mp4 = path.join(tmp, 'film.mp4');
      fs.writeFileSync(mp4, await stored(page, 'out/film.mp4'));
      const heard = decoded(mp4);
      // where there is noise alone, the export is as quiet as the denoised sound, not as the recorded one
      const off = 20 * Math.log10(alone(heard) / alone(got.samples));
      assert.ok(Math.abs(off) < 1.5, `the export's noise is ${off} dB from the denoised sound's (the recorded one's is ${lowered} dB up)`);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      await server.close();
    }
  },
);

const started = (page: Page) => page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });

const op = (page: Page, name: string, body: object) =>
  page.evaluate(
    async ([name, body]) =>
      (await fetch(`/api/ops/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json(),
    [name, body] as const,
  );

/** The stage server's /sound for the composition's sound with its <Denoise>, as the preview asks it. */
async function sound(page: Page): Promise<{ making: boolean; samples: Float32Array }> {
  const got = await page.evaluate(async () => {
    const r = await fetch('/sound?src=media%2Fnoisy.wav&denoise=rnnoise%3A100');
    if (!r.ok) throw new Error(`/sound: ${r.status} ${await r.text()}`);
    const bytes = new Uint8Array(await r.arrayBuffer());
    let bin = '';
    for (let k = 0; k < bytes.length; k += 0x8000) bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
    return { making: r.headers.get('x-moga-denoise') === 'making', b64: btoa(bin) };
  });
  const b = Buffer.from(got.b64, 'base64');
  return { making: got.making, samples: new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) };
}

/** A project file as the tab mirrored it to browser storage. */
async function stored(page: Page, rel: string): Promise<Buffer> {
  for (let i = 0; ; i++) {
    const b64 = await page.evaluate(async (rel) => {
      try {
        let d = await navigator.storage.getDirectory();
        const parts = ['moga', 'project', ...rel.split('/')];
        for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
        const bytes = new Uint8Array(await (await (await d.getFileHandle(parts.at(-1)!)).getFile()).arrayBuffer());
        let bin = '';
        for (let k = 0; k < bytes.length; k += 0x8000) bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
        return btoa(bin);
      } catch {
        return null;
      }
    }, rel);
    if (b64) return Buffer.from(b64, 'base64');
    if (i > 100) throw new Error(`${rel} never reached browser storage`);
    await page.waitForTimeout(100);
  }
}

const floats = (f: string) => {
  const b = fs.readFileSync(f);
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / Math.max(1, x.length));
/** How far `a` is from `b`, as the level of their difference below `b`'s, dB; they must be as long. */
function below(a: Float32Array, b: Float32Array): number {
  assert.equal(a.length, b.length);
  let d = 0;
  for (let i = 0; i < a.length; i++) d += (a[i]! - b[i]!) ** 2;
  return 20 * Math.log10(Math.sqrt(d / a.length) / rms(b));
}
/** A film's sound, stereo at 48 kHz, as ffmpeg decodes it. */
function decoded(file: string): Float32Array {
  const r = spawnSync(ffmpeg(), ['-v', 'error', '-i', file, '-map', '0:a', '-ac', '2', '-ar', '48000', '-f', 'f32le', '-'], { maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr?.toString());
  return new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.byteLength));
}
