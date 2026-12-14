// Run with Node from the MOGA checkout. Writes only to a fresh temporary directory.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const local = (p) => import(pathToFileURL(path.resolve(p)).href);
const { serve } = await local('engine/web/serve.ts');
const { chromium } = await local('node_modules/playwright/index.mjs');
const pkg = path.resolve(process.env.MOGA_ENGINE_PKG || 'engine/pkg');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const read = (p) => fs.readFileSync(p, 'utf8');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-offsets-'));
const file = (name) => path.join(out, name);
const input = process.argv[2];
console.log('Output', out);
for (const name of ['moga_gpu.js', 'moga_gpu_bg.wasm']) console.log(name, hash(fs.readFileSync(path.join(pkg, name))));
const media = file('media');
fs.mkdirSync(media);
fs.mkdirSync(file('fonts'));
fs.writeFileSync(file('fonts/faces.json'), '[]');
const src = file('media/s0.mp4');
if (input) fs.copyFileSync(input, src);
else
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=320x180:rate=30:duration=8',
    '-c:v',
    'libx264',
    '-g',
    '60',
    '-bf',
    '2',
    '-pix_fmt',
    'yuv420p',
    src,
  ]);
for (let i = 1; i < 4; i++) fs.copyFileSync(src, file('media/s' + i + '.mp4'));
const probe = (p) =>
  JSON.parse(
    execFileSync(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,codec_name,avg_frame_rate,duration,nb_frames', '-of', 'json', p],
      { encoding: 'utf8' },
    ),
  ).streams[0];
const spec = probe(src);
const [num, den] = spec.avg_frame_rate.split('/').map(Number);
assert(spec.codec_name === 'h264' && num / den === 30 && +spec.duration >= 8, JSON.stringify(spec));
const [w, h] = input ? [3840, 2160] : [640, 360];
if (input) assert(spec.width === w && spec.height === h, 'Provide 3840x2160 H.264 30p');
console.log('Input', spec, hash(fs.readFileSync(src)));
const main = read('engine/web/main.js');
const marked = main.replace(
  'await exportFilm(engine.ask, {',
  `await exportFilm(async (...args) => {
  const result = await engine.ask(...args);
  if (args[0].op === 'planes') {
    const digest = await crypto.subtle.digest('SHA-256', result.bytes);
    const sha = Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2,'0')).join('');
    (window.__planes ??= []).push({frame: args[0].at.frame, sha,
      waited: result.answer?.wants?.filter(x => x.waited).length ?? 0});
  }
  return result;
}, {`,
);
assert.notEqual(main, marked, 'Adapt the exportFilm observation point to this checkout');
const browser = await chromium.launch({
  channel: 'chromium',
  args: ['--disable-accelerated-video-encode', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-gpu'],
});
let server;
const timeout = setTimeout(() => {
  console.error('Export timed out');
  process.exit(1);
}, 300000);
try {
  server = await serve(0, out, { sources: out, media });
  let reference;
  for (const round of [1, 2])
    for (const mode of ['same', 'separate']) {
      const id = mode + '-' + round;
      const tracks = [0, 1, 2, 3].map(
        (i) =>
          `<Video id="v${i}" src="media/s${mode === 'same' ? 0 : i}.mp4" x={${(w * (1 + 2 * (i % 2))) / 4}} y={${(h * (1 + 2 * (i >> 1))) / 4}} w={${w / 2}} h={${h / 2}} offset={${2 * i}} />`,
      );
      fs.writeFileSync(
        file(id + '.tsx'),
        `export default (<Composition id="compare" width={${w}} height={${h}} fps={30} duration={2} background="#000">${tracks.join('')}</Composition>);`,
      );
      const ctx = await browser.newContext();
      await ctx.route('**/main.js', (route) => route.fulfill({ contentType: 'text/javascript', body: marked }));
      await ctx.route('**/pkg/*', (route) => {
        const name = path.basename(new URL(route.request().url()).pathname);
        if (!['moga_gpu.js', 'moga_gpu_bg.wasm'].includes(name)) return route.abort();
        return route.fulfill({ path: path.join(pkg, name), contentType: name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' });
      });
      const page = await ctx.newPage();
      const paths = new Set();
      page.on('response', (r) => {
        const pathname = new URL(r.url()).pathname;
        if (r.status() === 206 && pathname.startsWith('/media/')) paths.add(pathname);
      });
      page.on('console', (msg) => {
        if (msg.type() === 'error') console.error(msg.text().slice(0, 350));
      });
      page.on('pageerror', (e) => console.error(e.message));
      await page.clock.setFixedTime(new Date('2026-12-14T00:00:00.000Z'));
      await page.goto('http://localhost:' + server.address().port + '/?source=' + id + '.tsx&hold');
      await page.waitForFunction(() => window.moga, undefined, { timeout: 60000 });
      const state = await page.evaluate(() => window.moga);
      assert(state.ready, JSON.stringify(state).slice(0, 400));
      const data = Buffer.from(await page.evaluate(async () => (await window.mogaExport({ from: 0, to: 10, crf: 18 })).bytes), 'base64');
      const planes = await page.evaluate(() => window.__planes);
      await ctx.close();
      fs.writeFileSync(file(id + '.mp4'), data);
      const record = { id, paths: [...paths], planes, mp4: hash(data) };
      fs.writeFileSync(file(id + '.json'), JSON.stringify(record, null, 2));
      console.log(id, record.mp4, paths.size, 'paths', planes?.length, 'frames');
      assert.equal(paths.size, mode === 'same' ? 1 : 4);
      assert.deepEqual(
        planes.map((p) => p.frame),
        Array.from({ length: 10 }, (_, i) => i),
      );
      assert(
        planes.every((p) => p.waited === 0),
        'Unresolved source frames. Inspect ' + id + '.json',
      );
      assert(new Set(planes.map((p) => p.sha)).size > 1, 'No motion in exported frames');
      assert.equal(+probe(file(id + '.mp4')).nb_frames, 10);
      execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', file(id + '.mp4'), '-f', 'null', '-']);
      reference ??= { planes, data };
      assert.deepEqual(planes, reference.planes, 'Different NV12 frames');
      assert(data.equals(reference.data), 'NV12 matches but MP4 differs. Check encoder and metadata.');
    }
  console.log('PASS: 40 readbacks, no unresolved frames, four identical MP4s');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  server?.close();
  server?.closeAllConnections();
  clearTimeout(timeout);
  await Promise.race([
    browser.close(),
    new Promise((resolve) =>
      setTimeout(() => {
        console.warn('Playwright has not acknowledged browser shutdown after 120 s.');
        resolve();
      }, 120000),
    ),
  ]);
}
// The repository server can keep background handles after close.
process.exit(process.exitCode ?? 0);
