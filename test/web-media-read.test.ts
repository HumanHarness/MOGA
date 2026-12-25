// The web version reads pictures, videos and sounds without ffmpeg (#1264, docs/decisions/web.md row 15): the tab's
// reader (web/src/media-read.ts, the browser's own decoders) answers what the desktop's (ops/media-read.ts, ffprobe and
// ffmpeg) does for the same files: the same facts, stills and strips that look the same, the same waveform, and a
// sound clip of the length asked for. Then the operations that use it work in the tab: look at a picture, and the
// library's placeholders for a picture and a video.
// Builds the tab like web-boot.test.ts (MOGA_WEB_DIST reuses one). It needs ffmpeg for the desktop's side, so it is a render
// test (Chromium and ffmpeg), not a web one.
import { lookOf } from '../ops/input-look.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import type { Page, Worker } from 'playwright';
import { pictureGrey, probeMedia, sampleChunks, samplesOf, soundClip, stillOf, stripOf, videoGreys } from '../ops/media-read.ts';
import { launchChromium } from './web-chromium.ts';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-media-read-'));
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
const server = await preview({
  configFile: path.join(repo, 'web/vite.config.ts'),
  logLevel: 'error',
  build: { outDir: dist },
  preview: { port: 0, host: '127.0.0.1' },
});
const base = server.resolvedUrls!.local[0]!;
after(async () => {
  await server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const browser = await launchChromium();
after(() => browser.close());

// the files: a picture, a video with sound (VP9 and Opus, which every Chromium decodes) and a sound; the video counts its
// frames on screen, so a wrong frame is a different picture
const media = path.join(tmp, 'media');
fs.mkdirSync(media, { recursive: true });
const ff = (...args: string[]) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args]);
  assert.equal(r.status, 0, r.stderr?.toString());
};
ff('-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25', '-frames:v', '1', '-q:v', '2', path.join(media, 'pic.jpg'));
// prettier-ignore
ff('-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '4', '-c:v', 'libvpx-vp9', '-b:v', '800k', '-pix_fmt', 'yuv420p', '-c:a', 'libopus', path.join(media, 'clip.webm'));
// a sound whose loudness rises and falls, so its waveform has a shape to compare
// prettier-ignore
ff('-f', 'lavfi', '-i', "aevalsrc='0.8*sin(2*PI*220*t)*abs(sin(PI*t/3))|0.4*sin(2*PI*330*t)':s=44100:d=6", '-c:a', 'pcm_s16le', path.join(media, 'tone.wav'));
// Two flat patches with known Log codes, independent of the moving pattern in testsrc2.
ff(
  '-f',
  'lavfi',
  '-i',
  "nullsrc=s=96x48:r=4,geq=lum='if(lt(X,48),105,125)':cb='if(lt(X,24),128,110)':cr='if(lt(X,24),128,150)'",
  '-t',
  '1',
  '-c:v',
  'libvpx-vp9',
  '-lossless',
  '1',
  '-color_range',
  'tv',
  '-colorspace',
  'bt709',
  path.join(media, 'log.webm'),
);
ff('-f', 'lavfi', '-i', 'color=c=0x866f59:s=96x48', '-frames:v', '1', path.join(media, 'log.png'));
const FILES = ['pic.jpg', 'clip.webm', 'tone.wav', 'log.webm', 'log.png'];

/** Raw RGB of an encoded picture, with its size. */
function rgb(bytes: Uint8Array): { w: number; h: number; data: Buffer } {
  const f = path.join(tmp, `pic-${Math.random().toString(36).slice(2)}`);
  fs.writeFileSync(f, bytes);
  const p = probeMedia(f).video!;
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 });
  return { w: p.width, h: p.height, data: r.stdout };
}
/** How alike two pictures are, in dB, over 4 × 4 blocks' mean colours: what they show and in which colours, not how
 * each scaler draws a hard edge (ffmpeg's bicubic and the browser's differ there by a level or two on a test chart). */
function psnr(a: Uint8Array, b: Uint8Array): number {
  const A = rgb(a),
    B = rgb(b);
  assert.deepEqual([A.w, A.h], [B.w, B.h], 'the same size');
  const K = 4;
  let se = 0,
    n = 0;
  for (let by = 0; by + K <= A.h; by += K)
    for (let bx = 0; bx + K <= A.w; bx += K)
      for (let c = 0; c < 3; c++) {
        let sa = 0,
          sb = 0;
        for (let y = by; y < by + K; y++)
          for (let x = bx; x < bx + K; x++) {
            sa += A.data[(y * A.w + x) * 3 + c];
            sb += B.data[(y * B.w + x) * 3 + c];
          }
        se += ((sa - sb) / (K * K)) ** 2;
        n++;
      }
  const mse = se / n;
  return mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse);
}

type Reader = Record<string, (...a: unknown[]) => Promise<unknown> | unknown>;
async function inTab(w: Worker, name: string, ...args: unknown[]): Promise<Uint8Array | unknown> {
  const r = await w.evaluate(
    async ([name, args]) => {
      const m = (globalThis as unknown as { mogaMediaRead: Reader }).mogaMediaRead;
      const out = await m[name as string](...(args as unknown[]));
      if (out instanceof Uint8Array || out instanceof Int16Array) {
        const b = new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
        let bin = '';
        for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
        return { bytes: btoa(bin), int16: out instanceof Int16Array };
      }
      return { value: out };
    },
    [name, args] as const,
  );
  if ('value' in r) return r.value;
  const b = new Uint8Array(Buffer.from(r.bytes, 'base64'));
  return r.int16 ? new Int16Array(b.buffer, 0, b.length / 2) : b;
}

const op = (page: Page, name: string, body: object) =>
  page.evaluate(
    async ([name, body]) =>
      (await fetch(`/api/ops/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json(),
    [name, body] as const,
  );

test('the tab reads pictures, videos and sounds as the desktop does, and its operations use that', { timeout: 300_000 }, async () => {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
  for (const name of FILES) {
    const r = await op(page, 'import_file', { name, data: fs.readFileSync(path.join(media, name)).toString('base64') });
    assert.ok(r.ok, JSON.stringify(r));
  }
  const w = page.workers().find((x) => /engine-worker/.test(x.url()))!;
  const at = (name: string) => `/moga/project/media/${name}`;
  for (const name of FILES) await inTab(w, 'readFacts', at(name));

  // facts: the same size, frame rate and length (to a frame)
  for (const name of FILES) {
    const desk = probeMedia(path.join(media, name));
    const tab = (await inTab(w, 'probeMedia', at(name))) as typeof desk;
    assert.deepEqual(
      { w: tab.video?.width, h: tab.video?.height, fps: tab.video?.fps, sound: !!tab.audio },
      { w: desk.video?.width, h: desk.video?.height, fps: desk.video?.fps, sound: !!desk.audio },
      name,
    );
    assert.ok(Math.abs((tab.duration ?? 0) - (desk.duration ?? 0)) <= 0.05, `${name}: ${tab.duration} s here, ${desk.duration} s on the desktop`);
  }

  // stills: a picture made smaller, a video's frame at 1.5 s (frame 37 on its counter), fitted in a box
  const stills: [string, object][] = [
    ['pic.jpg', { width: 320, format: 'png' }],
    ['clip.webm', { at: 1.5, width: 320, format: 'png' }],
    ['clip.webm', { at: 1.5, box: 100, format: 'png' }],
    ['pic.jpg', { width: 640, format: 'jpeg' }],
  ];
  const seen: Record<string, number> = {};
  for (const [name, o] of stills) {
    const desk = await stillOf({ file: path.join(media, name) }, o as never);
    const tab = (await inTab(w, 'stillOf', { file: at(name) }, o)) as Uint8Array;
    const db = psnr(tab, desk);
    seen[`${name} ${JSON.stringify(o)}`] = +db.toFixed(1);
    assert.ok(db >= 35, `${name} ${JSON.stringify(o)}: ${db.toFixed(1)} dB from the desktop's`);
  }
  const look = await lookOf('', 'slog3-sgamut3cine');
  for (const name of ['log.webm', 'log.png']) {
    const o = { format: 'png' as const, look };
    const desk = rgb(await stillOf({ file: path.join(media, name) }, o));
    const tab = rgb((await inTab(w, 'stillOf', { file: at(name) }, o)) as Uint8Array);
    assert.deepEqual([tab.w, tab.h], [96, 48]);
    for (const x of [24, 72]) {
      const i = 3 * (24 * desk.w + x);
      const got = tab.data.subarray(i, i + 3),
        want = desk.data.subarray(i, i + 3);
      assert.ok(
        got.every((v, k) => Math.abs(v - want[k]!) <= 3),
        `${name} at ${x}: ${got.toString('hex')} vs ${want.toString('hex')}`,
      );
    }
  }
  // A saturated red bar exposes a source Y′CbCr matrix accidentally kept on the RGB output.
  const red = { at: 1.5, format: 'png' as const, look };
  for (const bytes of [
    await stillOf({ file: path.join(media, 'clip.webm') }, red),
    (await inTab(w, 'stillOf', { file: at('clip.webm') }, red)) as Uint8Array,
  ]) {
    const { w, data } = rgb(bytes);
    const i = (251 * w + 51) * 3;
    assert.ok(data[i]! >= 250 && data[i + 1]! <= 3 && data[i + 2]! <= 3, data.subarray(i, i + 3).toString('hex'));
  }
  const logStrip = { frames: 2, width: 96, duration: 1, look };
  const strip = rgb((await inTab(w, 'stripOf', at('log.webm'), logStrip)) as Uint8Array);
  const expected = rgb(await stripOf(path.join(media, 'log.webm'), logStrip));
  assert.deepEqual([strip.w, strip.h], [192, 48]);
  for (const x of [24, 72, 120, 168]) {
    const i = 3 * (24 * strip.w + x);
    assert.ok(
      strip.data.subarray(i, i + 3).every((v, k) => Math.abs(v - expected.data[i + k]!) <= 6),
      `Log strip at ${x}`,
    );
  }
  // a frame off is another picture: the frame before 1.5 s is far from the desktop's frame at 1.5 s
  const off = (await inTab(w, 'stillOf', { file: at('clip.webm') }, { at: 1.46, width: 320, format: 'png' })) as Uint8Array;
  const offDb = psnr(off, await stillOf({ file: path.join(media, 'clip.webm') }, { at: 1.5, width: 320, format: 'png' }));
  assert.ok(offDb < seen['clip.webm {"at":1.5,"width":320,"format":"png"}'] - 10, `a frame off is ${offDb.toFixed(1)} dB`);

  // a strip of ten frames
  const sprite = { frames: 10, width: 96, duration: 4 };
  const stripTab = (await inTab(w, 'stripOf', at('clip.webm'), sprite)) as Uint8Array;
  const stripDesk = await stripOf(path.join(media, 'clip.webm'), sprite);
  const stripDb = psnr(stripTab, stripDesk);
  assert.ok(stripDb >= 30, `strip: ${stripDb.toFixed(1)} dB`);

  // the small grey pictures compare measures: the same frames and the same part of them, fewer where the video ends
  const apart = (a: Uint8Array, b: Uint8Array) => a.reduce((sum, v, k) => sum + Math.abs(v - b[k]!), 0) / a.length;
  const greys = { width: 160, height: 90, region: [0.25, 0.1, 0.5, 0.6] as [number, number, number, number] };
  const greyPic = (await inTab(w, 'pictureGrey', at('pic.jpg'), greys)) as Uint8Array;
  const picApart = apart(greyPic, await pictureGrey(path.join(media, 'pic.jpg'), greys));
  assert.ok(picApart < 4, `a picture in grey is ${picApart.toFixed(1)} levels from the desktop's`);
  const stretch = { ...greys, from: 3, frames: 40, fps: 30 };
  const deskGreys = await videoGreys(path.join(media, 'clip.webm'), stretch);
  const tabGreys = ((await inTab(w, 'videoGreys', at('clip.webm'), stretch)) as Record<string, number>[]).map((g) => Uint8Array.from(Object.values(g)));
  assert.ok(deskGreys.length < 40 && Math.abs(tabGreys.length - deskGreys.length) <= 1, `${tabGreys.length} frames here, ${deskGreys.length} on the desktop`);
  for (const k of [0, 7, 20]) {
    const same = apart(tabGreys[k]!, deskGreys[k]!);
    const later = apart(tabGreys[k]!, deskGreys[k + 3]!);
    assert.ok(same < 4 && same < later / 2, `frame ${k}: ${same.toFixed(1)} levels from the desktop's, ${later.toFixed(1)} from one 3 later`);
  }

  // the waveform's samples: mono at 8 kHz, as long, and the same shape
  const desk = await samplesOf(path.join(media, 'tone.wav'), { rate: 8000, channels: 1 });
  const tab = (await inTab(w, 'samplesOf', at('tone.wav'), { rate: 8000, channels: 1 })) as Int16Array;
  assert.ok(Math.abs(tab.length - desk.length) <= 8, `${tab.length} samples here, ${desk.length} on the desktop`);
  const env = (x: Int16Array) =>
    Array.from({ length: 60 }, (_, k) => Math.max(...x.subarray(Math.floor((k * x.length) / 60), Math.floor(((k + 1) * x.length) / 60)).map(Math.abs)));
  const [a, b] = [env(tab), env(desk)];
  const worst = Math.max(...a.map((v, k) => Math.abs(v - b[k]) / 32768));
  assert.ok(worst < 0.03, `the waveforms' peaks differ by ${worst.toFixed(3)} at most`);

  // the whole sound a stretch at a time (transcribe, #2083) is the sound read at once, on both
  for (const name of ['tone.wav', 'clip.webm']) {
    const o = { rate: 16000, channels: 1 };
    const once = await samplesOf(path.join(media, name), o);
    const parts: Int16Array[] = [];
    for await (const c of sampleChunks(path.join(media, name), o)) parts.push(c);
    assert.deepEqual(Int16Array.from(parts.flatMap((p) => Array.from(p))), once, `${name} on the desktop`);
    const tabOnce = (await inTab(w, 'samplesOf', at(name), o)) as Int16Array;
    assert.deepEqual((await inTab(w, 'sampleStream', at(name), o)) as Int16Array, tabOnce, `${name} in the tab`);
  }

  // An audio control reads a bounded window, including when it starts inside a decoded packet.
  const window = { rate: 16000, channels: 1, from: 0.357, seconds: 1.2 };
  const desktopWindow = await samplesOf(path.join(media, 'tone.wav'), window);
  const browserWindow = (await inTab(w, 'samplesOf', at('tone.wav'), window)) as Int16Array;
  assert.equal(desktopWindow.length, 19200);
  assert.ok(Math.abs(browserWindow.length - desktopWindow.length) <= 2);
  const peaks = env(desktopWindow);
  assert.ok(env(browserWindow).every((v, i) => Math.abs(v - peaks[i]!) < 0.03 * 32768));

  // a sound clip to hear: 2 s from 1 s, which the browser plays
  const clip = (await inTab(w, 'soundClip', at('tone.wav'), { from: 1, seconds: 2 })) as Uint8Array;
  fs.writeFileSync(path.join(tmp, 'clip.m4a'), clip);
  const heard = probeMedia(path.join(tmp, 'clip.m4a'));
  assert.ok(heard.audio && Math.abs((heard.duration ?? 0) - 2) < 0.1, JSON.stringify(heard));

  // the operations: look at a picture, and the library's placeholders
  const looked = await op(page, 'look', { media: 'media/pic.jpg' });
  assert.ok(looked.ok, JSON.stringify(looked).slice(0, 400));
  const listed = await op(page, 'browse', {});
  assert.ok(listed.ok, JSON.stringify(listed).slice(0, 400));
  const items = (listed.result.items ?? []) as { name: string; placeholder?: string }[];
  for (const name of ['pic.jpg', 'clip.webm'])
    assert.ok(
      items.find((i) => i.name.endsWith(name))?.placeholder,
      `${name} has a placeholder: ${JSON.stringify(items.map((i) => [i.name, !!i.placeholder]))}`,
    );
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ stills: seen, offFrame: +offDb.toFixed(1), strip: +stripDb.toFixed(1), peaks: +worst.toFixed(4) }));
});

test('the web stage shows the interpreted video frame and removes the look on reset', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(new URL('stage.html', base).href);
    const src = 'data:video/webm;base64,' + fs.readFileSync(path.join(media, 'clip.webm')).toString('base64');
    const load = (colour: string | null) =>
      page.evaluate(({ src, colour }) => window.postMessage(JSON.stringify({ type: 'load', reference: 'media/clip.webm', src, colour }), '*'), { src, colour });
    await load('logc4-awg4');
    await page.waitForFunction(
      () => {
        const canvas = document.querySelector<HTMLCanvasElement>('video + canvas');
        return canvas && canvas.getContext('2d')!.getImageData(0, 0, 1, 1).data[3] === 255;
      },
      null,
      { timeout: 15000 },
    );
    const interpreted = await page.evaluate(() => document.querySelector<HTMLCanvasElement>('video + canvas')!.toDataURL());
    const expected = await stillOf({ file: path.join(media, 'clip.webm') }, { at: 0, format: 'png', look: await lookOf('', 'logc4-awg4') });
    const pixels = Buffer.from(interpreted.split(',')[1]!, 'base64');
    assert.ok(psnr(pixels, expected) > 25, 'interpreted frame matches the desktop still');
    await load(null);
    await page.waitForFunction(() => document.querySelector('video') && !document.querySelector('video + canvas'));
  } finally {
    await page.close();
  }
});

test('the desktop makes a sound clip of the length asked for', async () => {
  fs.writeFileSync(path.join(tmp, 'desk.m4a'), await soundClip(path.join(media, 'tone.wav'), { from: 1, seconds: 2 }));
  const p = probeMedia(path.join(tmp, 'desk.m4a'));
  assert.ok(p.audio && Math.abs((p.duration ?? 0) - 2) < 0.1, JSON.stringify(p));
});
