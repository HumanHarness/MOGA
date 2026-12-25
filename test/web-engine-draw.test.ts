// The web version draws a TSX composition with MOGA's engine, as the desktop does (#1258, docs/decisions/web.md row
// 13): its stills and its video come from the engine's Wasm build in the tab (web/src/engine-draw.ts), and look as
// moga-gpu draws the same file on the desktop (ops/engine-draw.ts): the same frames, the same text in the same faces,
// the same picture and video frames, the same colours in the film, the same sound under it (its <Audio>, placed by the
// engine and mixed by its mixer). A smaller export is the same film made smaller.
// Builds the tab like web-boot.test.ts (MOGA_WEB_DIST reuses one, built with engine/pkg) and runs it in Chromium over
// SwiftShader's WebGPU; the desktop's side is engine/target/release/moga-gpu (or MOGA_GPU) with ffmpeg, so it is a
// render test.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium, type Page } from 'playwright';
import { ffmpeg } from '../ops/ffmpeg.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';

const repo = path.resolve(import.meta.dirname, '..');
const gpu = engineBinary();
const fixture = path.join(repo, 'engine/fixture/source/media');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-engine-draw-'));
// a second of a 440 Hz tone at 44.1 kHz (ffmpeg's sine is at 1/8), so the tab resamples it to the mixer's 48 kHz
const tone = path.join(tmp, 'tone.wav');
spawnSync(ffmpeg(), ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=1', '-ac', '2', tone]);
const video = path.join(tmp, 'testsrc.webm');
const mediaOf = (name: string) => (name === 'tone.wav' ? tone : name === 'testsrc.webm' ? video : path.join(fixture, name));
// MOGA_KEEP=1 keeps the pictures and films compared (printed at the end)
after(() => !process.env.MOGA_KEEP && fs.rmSync(tmp, { recursive: true, force: true }));

const film = `export default (
  <Composition id="film" width={640} height={360} fps={30} duration={2} background="#f4f1ea">
    <Image id="picture" src="media/picture.png" x={150} y={180} w={220} h={220} fit="cover" radius={24} />
    <Video id="clip" src="media/testsrc.webm" x={470} y={130} w={240} h={135} radius={12} />
    <Rect id="bar" w={200} h={24} x={[{ at: 0, value: 340 }, { at: 2, value: 520 }]} y={300} fill="#3050c8" radius={12} />
    <Text id="title" text="Engine 引擎 draws" x={470} y={240} size={30} color="#1b1b1f" />
    <Audio id="tone" src="media/tone.wav" start={0.5} volume={0.5} fadeOut={0.5} />
  </Composition>
);
`;

// an <Html> page with its own stylesheet beside it, a box sliding 100 px a second by a CSS animation (the clock shim sets
// it to the frame's time), drawn by the page around the kernel with HTML-in-Canvas
const paged = `export default (
  <Composition id="paged" width={320} height={180} fps={30} duration={2} background="#202020">
    <Html id="box" src="pages/box.html" x={160} y={90} w={240} h={120} />
  </Composition>
);
`;
const boxPage = `<!doctype html>
<html>
  <head><meta charset="utf-8" /><link rel="stylesheet" href="box.css" /></head>
  <body><div class="box"></div></body>
</html>
`;
const boxCss = `html, body { margin: 0; overflow: hidden; background: #3050c8; }
.box { position: absolute; left: 0; top: 40px; width: 40px; height: 40px; background: #ffd400; animation: slide 2s linear both; }
@keyframes slide { from { transform: translateX(0); } to { transform: translateX(200px); } }
`;

const ready = fs.existsSync(path.join(repo, 'engine/pkg/moga_gpu_bg.wasm')) && fs.existsSync(gpu);
test(
  'the tab draws a TSX composition with the engine as the desktop does',
  { skip: !ready && 'needs engine/pkg and moga-gpu built', timeout: 600_000 },
  async () => {
    // CI makes this fixture for the engine checks. A clean local checkout has no generated clip.
    const clip = spawnSync(ffmpeg(), [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x360:rate=30',
      '-t',
      '3',
      '-c:v',
      'libvpx-vp9',
      '-b:v',
      '1M',
      '-pix_fmt',
      'yuv420p',
      video,
    ]);
    assert.equal(clip.status, 0, clip.error?.message ?? clip.stderr.toString());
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
    // the engine is in the site under its own bytes' name
    const engineDir = fs.readdirSync(path.join(dist, 'engine'));
    assert.equal(engineDir.length, 1);
    assert.deepEqual(fs.readdirSync(path.join(dist, 'engine', engineDir[0]!)).sort(), ['moga_gpu.js', 'moga_gpu_bg.wasm']);
    const server = await preview({
      configFile: path.join(repo, 'web/vite.config.ts'),
      logLevel: 'error',
      build: { outDir: dist },
      preview: { port: 0, host: '127.0.0.1' },
    });
    const base = server.resolvedUrls!.local[0]!;
    const browser = await chromium.launch({
      ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
      args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist'],
    });
    try {
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(base);
      await started(page);
      for (const name of ['picture.png', 'testsrc.webm', 'tone.wav']) {
        const r = await op(page, 'import_file', { name, data: fs.readFileSync(mediaOf(name)).toString('base64') });
        assert.ok(r.ok, JSON.stringify(r));
        assert.equal(r.result.path, `media/${name}`);
      }
      // the composition, as a project read from browser storage has it
      await page.waitForTimeout(1500);
      await page.evaluate(
        async (text) => {
          let d = await navigator.storage.getDirectory();
          for (const p of ['moga', 'project', 'compositions']) d = await d.getDirectoryHandle(p, { create: true });
          const put = async (dir: FileSystemDirectoryHandle, name: string, body: string) => {
            const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
            await w.write(body);
            await w.close();
          };
          await put(d, 'film.tsx', text.film);
          await put(d, 'paged.tsx', text.paged);
          const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('moga').then((m) => m.getDirectoryHandle('project'));
          const pages = await root.getDirectoryHandle('pages', { create: true });
          await put(pages, 'box.html', text.boxPage);
          await put(pages, 'box.css', text.boxCss);
        },
        { film, paged, boxPage, boxCss },
      );
      await page.reload();
      await started(page);

      // the desktop's project: the same files, the tab's moga.json among them
      const desk = path.join(tmp, 'desk');
      fs.mkdirSync(path.join(desk, 'compositions'), { recursive: true });
      fs.mkdirSync(path.join(desk, 'media'), { recursive: true });
      fs.writeFileSync(path.join(desk, 'moga.json'), await stored(page, 'moga.json'));
      fs.writeFileSync(path.join(desk, 'compositions/film.tsx'), film);
      for (const name of ['picture.png', 'testsrc.webm', 'tone.wav']) fs.copyFileSync(mediaOf(name), path.join(desk, 'media', name));
      const native = (...args: string[]) => {
        const r = spawnSync(gpu, ['--source', path.join(desk, 'compositions/film.tsx'), '--media', desk, '--no-device-fonts', ...args], {
          cwd: repo,
          encoding: 'utf8',
        });
        assert.equal(r.status, 0, r.stderr);
      };

      // stills: the tab's PNGs against moga-gpu's
      const frames = [0, 30, 59];
      const stills = await op(page, 'still', { composition: 'film', t: frames.map((f) => `${f}f`) });
      assert.ok(stills.ok, JSON.stringify(stills).slice(0, 600));
      const nativeDir = path.join(tmp, 'native-stills');
      fs.mkdirSync(nativeDir);
      const seen: Record<string, number> = {};
      for (const [k, s] of (stills.result as { frame: number; file: string }[]).entries()) {
        assert.equal(s.frame, frames[k]);
        native('--from', String(s.frame), '--to', String(s.frame), '--out', nativeDir);
        const web = path.join(tmp, `web-${s.frame}.png`);
        fs.writeFileSync(web, await stored(page, s.file));
        const db = psnr(raw(web, 'rgb24'), raw(path.join(nativeDir, `${String(s.frame).padStart(5, '0')}.png`), 'rgb24'));
        seen[`still ${s.frame}`] = db;
        assert.ok(db >= 40, `frame ${s.frame}: ${db} dB from moga-gpu's`);
      }

      // the film: H.264 at CRF 18 from both, decoded and compared frame by frame
      const rendered = await op(page, 'render', { composition: 'film', quality: 'final', out: 'out/film.mp4' });
      assert.ok(rendered.ok, JSON.stringify(rendered).slice(0, 600));
      const webMp4 = path.join(tmp, 'web.mp4');
      fs.writeFileSync(webMp4, await stored(page, 'out/film.mp4'));
      const nativeMp4 = path.join(tmp, 'native.mp4');
      native('--from', '0', '--to', '59', '--encode', nativeMp4, '--encoder', 'ffmpeg', '--codec', 'h264', '--crf', '18', '--keyframe', '2');
      const a = frameList(webMp4, 640, 360);
      const b = frameList(nativeMp4, 640, 360);
      assert.equal(a.length, 60);
      assert.equal(b.length, 60);
      const films = a.map((f, i) => psnr(f, b[i]!));
      seen['film worst'] = Math.min(...films);
      assert.ok(Math.min(...films) >= 38, `the film's frames: ${films.join(', ')} dB`);
      // a frame off is another picture (the bar moves): each frame is the desktop's own, not its neighbour's
      seen['film, a frame off'] = psnr(a[30]!, b[31]!);
      assert.ok(seen['film, a frame off'] < films[30]! - 3, `a frame off: ${seen['film, a frame off']} dB`);

      // its sound: the tone half as loud from 0.5 s, fading out over the last half second of its file, as the desktop's
      // render hears it (test/engine-draw.test.ts), 50 ms at a time
      const heard = loudness(webMp4);
      const full = 0.5 / 8 / Math.SQRT2;
      const expected = (t: number) => (t < 0.5 || t >= 1.5 ? 0 : t < 1 ? full : full * (1.5 - t) * 2);
      assert.ok(Math.abs(heard.length * 0.05 - 2) < 0.1, `${heard.length * 0.05} s of sound`);
      const off = heard.map((v, k) => Math.abs(v - expected(k * 0.05 + 0.025)) / full);
      // the windows where it starts and stops are a codec's ramp and delay, not the mix
      const steady = off.filter((_, k) => ![9, 10, 29, 30].includes(k));
      seen['sound, worst off'] = +Math.max(...steady).toFixed(3);
      assert.ok(Math.max(...steady) < 0.08, `the sound's level against the mix asked for: ${off.map((v) => v.toFixed(2)).join(' ')}`);

      // H.265 (issue #2523): the same film where this browser has an encoder for it, tagged as players expect; a refusal
      // in words before a frame is drawn where it has none (Chromium over SwiftShader)
      const has265 = await page.evaluate(
        async () =>
          (await VideoEncoder.isConfigSupported({ codec: 'hvc1.1.6.L93.B0', width: 640, height: 360, bitrate: 1_000_000 }).catch(() => null))?.supported ===
          true,
      );
      const h265 = await op(page, 'render', { composition: 'film', quality: 'final', encode: { codec: 'h265' }, out: 'out/film-265.mp4' });
      if (has265) {
        assert.ok(h265.ok, JSON.stringify(h265).slice(0, 600));
        const mp4 = path.join(tmp, 'web-265.mp4');
        fs.writeFileSync(mp4, await stored(page, 'out/film-265.mp4'));
        assert.ok(fs.readFileSync(mp4).includes('hvc1'), 'tagged hvc1, which QuickTime plays');
        const frames265 = frameList(mp4, 640, 360).map((f, i) => psnr(f, b[i]!));
        assert.equal(frames265.length, 60);
        seen['h265 worst'] = Math.min(...frames265);
        assert.ok(Math.min(...frames265) >= 34, `the H.265 film's frames: ${frames265.join(', ')} dB`);
      } else {
        assert.equal(h265.ok, false);
        assert.match(h265.error, /H\.265/);
        assert.doesNotMatch(h265.error, /web\.export/, 'the refusal is words, not a key');
      }
      seen['h265 encoded'] = Number(has265);

      // WebM (issue #2791): the same film in VP9 with its sound in Opus
      const webm = await op(page, 'render', { composition: 'film', quality: 'final', encode: { codec: 'vp9' }, out: 'out/film.webm' });
      assert.ok(webm.ok, JSON.stringify(webm).slice(0, 600));
      const webWebm = path.join(tmp, 'web.webm');
      fs.writeFileSync(webWebm, await stored(page, 'out/film.webm'));
      assert.deepEqual(streams(webWebm), ['vp9 640x360', 'opus']);
      const vp9 = frameList(webWebm, 640, 360).map((f, i) => psnr(f, b[i]!));
      assert.equal(vp9.length, 60);
      seen['webm worst'] = Math.min(...vp9);
      assert.ok(Math.min(...vp9) >= 36, `the WebM's frames: ${vp9.join(', ')} dB`);
      assert.ok(Math.abs(Math.max(...loudness(webWebm)) - Math.max(...heard)) / full < 0.08, 'as loud as the MP4');

      // transparent: the film without its ground, its colours and its alpha as moga-gpu draws them; one element alone,
      // cut to where it is over the film, without the film's sound
      const clearDir = path.join(tmp, 'native-clear');
      fs.mkdirSync(clearDir);
      native('--from', '30', '--to', '30', '--out', clearDir, '--no-ground');
      const drawn = raw(path.join(clearDir, '00030.png'), 'rgba');
      const clear = await op(page, 'render', { composition: 'film', quality: 'final', transparent: true, out: 'out/clear.webm' });
      assert.ok(clear.ok, JSON.stringify(clear).slice(0, 600));
      const clearWebm = path.join(tmp, 'clear.webm');
      fs.writeFileSync(clearWebm, await stored(page, 'out/clear.webm'));
      const frame30 = clearFrame(clearWebm, 30);
      seen['clear film, alpha'] = psnr(channel(frame30, 3), channel(drawn, 3));
      assert.ok(seen['clear film, alpha'] >= 36, `alpha ${seen['clear film, alpha']} dB from moga-gpu's`);
      seen['clear film, colours'] = psnr(over(frame30), over(drawn));
      assert.ok(seen['clear film, colours'] >= 34, `colours ${seen['clear film, colours']} dB from moga-gpu's`);

      const bar = await op(page, 'render', { composition: 'film', quality: 'final', element: 'bar', alone: true, transparent: true, out: 'out/bar.webm' });
      assert.ok(bar.ok, JSON.stringify(bar).slice(0, 600));
      const barWebm = path.join(tmp, 'bar.webm');
      fs.writeFileSync(barWebm, await stored(page, 'out/bar.webm'));
      // the bar goes from x 240–440 to 420–620 at y 288–312
      const [size, ...more] = streams(barWebm);
      assert.deepEqual(more, [], 'no sound');
      const [bw, bh] = size!.replace('vp9 ', '').split('x').map(Number) as [number, number];
      assert.ok(bw >= 370 && bw <= 384 && bh >= 24 && bh <= 28, `cut to ${bw}×${bh}`);
      const bar30 = clearFrame(barWebm, 30);
      const barAt = (x: number, y: number) => [...bar30.subarray((y * bw + x) * 4, (y * bw + x) * 4 + 4)];
      // at 1 s it spans 330–530 of the film: 90–290 of the cut
      assert.ok(barAt(20, bh / 2)[3]! < 12 && barAt(bw - 20, bh / 2)[3]! < 12, `clear beside it: ${barAt(20, bh / 2)} ${barAt(bw - 20, bh / 2)}`);
      assert.ok(
        barAt(190, bh / 2).every((v, k) => Math.abs(v - [0x30, 0x50, 0xc8, 255][k]!) <= 12),
        `its own colour: ${barAt(190, bh / 2)}`,
      );

      // half the size: the same film made smaller, all of it shown again after one element alone (the desktop shrinks its film with ffmpeg)
      const half = await op(page, 'render', { composition: 'film', quality: 'final', scale: 0.5, out: 'out/half.mp4' });
      assert.ok(half.ok, JSON.stringify(half).slice(0, 600));
      const halfMp4 = path.join(tmp, 'half.mp4');
      fs.writeFileSync(halfMp4, await stored(page, 'out/half.mp4'));
      const small = frameList(halfMp4, 320, 180);
      const shrunk = frameList(nativeMp4, 320, 180);
      assert.equal(small.length, 60);
      const halves = small.map((f, i) => psnr(f, shrunk[i]!));
      seen['half worst'] = Math.min(...halves);
      assert.ok(Math.min(...halves) >= 32, `the half-size film: ${halves.join(', ')} dB`);

      // exported again, it is the same film frame for frame (#2638). Held at this size: Chromium's H.264 encoder does not
      // write a 1080p film the same way twice, whatever draws it
      const again = await op(page, 'render', { composition: 'film', quality: 'final', scale: 0.5, out: 'out/again.mp4' });
      assert.ok(again.ok, JSON.stringify(again).slice(0, 600));
      const againMp4 = path.join(tmp, 'again.mp4');
      fs.writeFileSync(againMp4, await stored(page, 'out/again.mp4'));
      const other = frameList(againMp4, 320, 180).flatMap((f, i) => (f.equals(small[i]!) ? [] : [i]));
      assert.deepEqual(other, [], 'frames that differ between two exports');

      // an <Html> page: in the still and the film, at its frame, its stylesheet loaded from beside it
      const pagedStills = await op(page, 'still', { composition: 'paged', t: ['0f', '30f'] });
      assert.ok(pagedStills.ok, JSON.stringify(pagedStills).slice(0, 600));
      const [s0, s30] = (pagedStills.result as { file: string }[]).map((s) => s.file);
      const pngAt = async (rel: string) => {
        const f = path.join(tmp, path.basename(rel));
        fs.writeFileSync(f, await stored(page, rel));
        return raw(f, 'rgb24');
      };
      const px = (rgb: Buffer, x: number, y: number) => [...rgb.subarray((y * 320 + x) * 3, (y * 320 + x) * 3 + 3)];
      const near = (got: number[], want: number[]) => got.every((v, k) => Math.abs(v - want[k]!) <= 12);
      const [YELLOW, BLUE, GROUND] = [
        [0xff, 0xd4, 0x00],
        [0x30, 0x50, 0xc8],
        [0x20, 0x20, 0x20],
      ];
      const f0 = await pngAt(s0!),
        f30 = await pngAt(s30!);
      // the page spans 40–280 × 30–150; its box starts at its left (40–80) and is 100 px on at 1 s (140–180)
      assert.ok(near(px(f0, 60, 90), YELLOW) && near(px(f0, 160, 90), BLUE), `frame 0: ${px(f0, 60, 90)} ${px(f0, 160, 90)}`);
      assert.ok(near(px(f30, 60, 90), BLUE) && near(px(f30, 160, 90), YELLOW), `frame 30: ${px(f30, 60, 90)} ${px(f30, 160, 90)}`);
      assert.ok(near(px(f0, 20, 20), GROUND), `outside the page: ${px(f0, 20, 20)}`);
      const pagedFilm = await op(page, 'render', { composition: 'paged', quality: 'final', out: 'out/paged.mp4' });
      assert.ok(pagedFilm.ok, JSON.stringify(pagedFilm).slice(0, 600));
      const pagedMp4 = path.join(tmp, 'paged.mp4');
      fs.writeFileSync(pagedMp4, await stored(page, 'out/paged.mp4'));
      const pagedFrames = frameList(pagedMp4, 320, 180);
      assert.equal(pagedFrames.length, 60);
      seen['page in the film, frame 30'] = psnr(pagedFrames[30]!, raw420(f30));
      assert.ok(seen['page in the film, frame 30'] >= 35, `the film's frame 30 against its still: ${seen['page in the film, frame 30']} dB`);
      // Display P3, and a display's view of the project's colour configuration (docs/decisions/colour.md): a film and a
      // still leave as moga-gpu writes them; HDR where this browser writes 10-bit H.265, else a refusal in words
      const wide = await op(page, 'render', { composition: 'film', quality: 'final', encode: { colour: 'p3' }, out: 'out/p3.mp4' });
      assert.ok(wide.ok, JSON.stringify(wide).slice(0, 600));
      const filmPair = async (rel: string, name: string, ...args: string[]) => {
        const web = path.join(tmp, `web-${name}.mp4`);
        const desktop = path.join(tmp, `native-${name}.mp4`);
        fs.writeFileSync(web, await stored(page, rel));
        native('--from', '0', '--to', '59', '--encode', desktop, '--encoder', 'ffmpeg', '--crf', '18', '--keyframe', '2', ...args);
        const [w, d] = [frameList(web, 640, 360), frameList(desktop, 640, 360)];
        assert.equal(w.length, 60, name);
        seen[`${name} worst`] = Math.min(...w.map((f, i) => psnr(f, d[i]!)));
        assert.ok(seen[`${name} worst`]! >= 36, `${name}: ${seen[`${name} worst`]} dB from the desktop's`);
        return { tags: tags(web), desktop: tags(desktop), frames: w };
      };
      const p3 = await filmPair('out/p3.mp4', 'p3', '--codec', 'h264', '--colour', 'p3');
      assert.deepEqual(p3.tags, p3.desktop);
      assert.equal(p3.tags.color_primaries, 'smpte432');
      const hdr10 = await op(page, 'render', { composition: 'film', quality: 'final', encode: { codec: 'h265', colour: 'pq' }, out: 'out/pq.mp4' });
      if (hdr10.ok) {
        const pq = await filmPair('out/pq.mp4', 'pq', '--codec', 'h265', '--colour', 'pq');
        assert.deepEqual(pq.tags, pq.desktop);
      } else assert.match(hdr10.error, /H\.265/);
      seen['hdr encoded'] = Number(hdr10.ok);

      const config = path.join(repo, 'engine/fixture/ocio/mini-v1');
      const desktop = createContext(desk);
      await registry.run('set_project_colour', { config, working: 'ACEScg' }, desktop);
      await registry.run('set_delivery_view', { display: 'sRGB', view: 'Film' }, desktop);
      const colour = JSON.parse(fs.readFileSync(path.join(desk, 'moga.json'), 'utf8')).colour as { config: string; fromBt709: number[][] };
      const at = path.dirname(colour.config);
      const put = ['moga.json', ...fs.readdirSync(path.join(desk, at), { recursive: true }).map((f) => `${at}/${String(f).split(path.sep).join('/')}`)]
        .filter((f) => fs.statSync(path.join(desk, f)).isFile())
        .map((f) => [f, fs.readFileSync(path.join(desk, f)).toString('base64')] as const);
      await page.evaluate(async (put) => {
        for (const [f, b64] of put) {
          let d = await navigator.storage.getDirectory();
          const names = ['moga', 'project', ...f.split('/')];
          for (const n of names.slice(0, -1)) d = await d.getDirectoryHandle(n, { create: true });
          const w = await (await d.getFileHandle(names.at(-1)!, { create: true })).createWritable();
          await w.write(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
          await w.close();
        }
      }, put);
      await page.reload();
      await started(page);
      const view = ['--working', colour.fromBt709.flat().join(','), '--view'];
      view.push(JSON.stringify({ config: path.join(desk, colour.config), from: 'ACEScg', display: 'sRGB', view: 'Film' }));
      const seenThrough = await op(page, 'export_frame', { composition: 'film', t: '30f', out: 'out/film-view.png' });
      assert.ok(seenThrough.ok, JSON.stringify(seenThrough).slice(0, 600));
      assert.deepEqual(seenThrough.result.view, { display: 'sRGB', view: 'Film', chosen: 'project' });
      const viewDir = path.join(tmp, 'native-view');
      fs.mkdirSync(viewDir);
      native('--from', '30', '--to', '30', '--out', viewDir, ...view);
      const viewed = path.join(tmp, 'web-view.png');
      fs.writeFileSync(viewed, await stored(page, 'out/film-view.png'));
      seen['still through the view'] = psnr(raw(viewed, 'rgb24'), raw(path.join(viewDir, '00030.png'), 'rgb24'));
      assert.ok(seen['still through the view'] >= 40, `the still through the view: ${seen['still through the view']} dB from moga-gpu's`);
      assert.ok(psnr(raw(viewed, 'rgb24'), raw(path.join(nativeDir, '00030.png'), 'rgb24')) < 30, 'the view changes the picture');
      const through = await op(page, 'render', { composition: 'film', quality: 'final', out: 'out/view.mp4' });
      assert.ok(through.ok, JSON.stringify(through).slice(0, 600));
      await filmPair('out/view.mp4', 'film through the view', '--codec', 'h264', ...view);

      // a browser without HTML-in-Canvas (Firefox and Safari today) says so, in place of a frame without the page
      await page.addInitScript(() => delete (CanvasRenderingContext2D.prototype as { drawElementImage?: unknown }).drawElementImage);
      await page.reload();
      await started(page);
      const refused = await op(page, 'still', { composition: 'paged', t: ['0f'] });
      assert.equal(refused.ok, false);
      assert.match(refused.error, /当前浏览器无法渲染.*Use a recent Chrome or Edge/);
      assert.deepEqual(errors, []);
      console.log(JSON.stringify({ ...seen, ...(process.env.MOGA_KEEP ? { kept: tmp } : {}) }));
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

/** A project file as the tab mirrored it to browser storage (it is written there within a second or two). */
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

/** What a film holds: its picture's codec and size, its sound's codec. */
function streams(file: string): string[] {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,codec_type,width,height', '-of', 'json', file]);
  assert.equal(r.status, 0, r.stderr?.toString());
  const found = JSON.parse(r.stdout.toString()).streams as { codec_name: string; codec_type: string; width?: number; height?: number }[];
  return found.map((x) => (x.codec_type === 'video' ? `${x.codec_name} ${x.width}x${x.height}` : x.codec_name));
}

/** A frame of a transparent WebM as RGBA (libvpx reads its alpha; ffmpeg's own VP9 decoder leaves it out). */
function clearFrame(file: string, frame: number): Buffer {
  const pick = ['-vf', `select=eq(n\\,${frame})`, '-frames:v', '1'];
  const r = spawnSync(ffmpeg(), ['-v', 'error', '-c:v', 'libvpx-vp9', '-i', file, ...pick, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr?.toString());
  return r.stdout;
}
const channel = (rgba: Buffer, c: number) => Buffer.from(Uint8Array.from({ length: rgba.length / 4 }, (_, k) => rgba[k * 4 + c]!));
/** RGBA over mid grey, where a clear pixel's colour does not count. */
const over = (rgba: Buffer) => {
  const out = Buffer.alloc((rgba.length / 4) * 3);
  for (let k = 0; k < rgba.length / 4; k++) for (let c = 0; c < 3; c++) out[k * 3 + c] = 128 + ((rgba[k * 4 + c]! - 128) * rgba[k * 4 + 3]!) / 255;
  return out;
};

/** What a film says its colour is. */
function tags(file: string): Record<string, string> {
  const r = spawnSync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v',
    '-show_entries',
    'stream=color_primaries,color_transfer,color_space',
    '-of',
    'json',
    file,
  ]);
  assert.equal(r.status, 0, r.stderr?.toString());
  return JSON.parse(r.stdout.toString()).streams[0];
}

/** A picture's pixels as ffmpeg reads them. */
function raw(file: string, pixFmt: string): Buffer {
  const r = spawnSync(ffmpeg(), ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', pixFmt, '-'], { maxBuffer: 1 << 28 });
  assert.equal(r.status, 0, r.stderr?.toString());
  return r.stdout;
}

/** RGB pixels (320 × 180) as 4:2:0 planes, as ffmpeg makes them. */
function raw420(rgb: Buffer): Buffer {
  const r = spawnSync(
    ffmpeg(),
    ['-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '320x180', '-i', '-', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-'],
    {
      input: rgb,
      maxBuffer: 1 << 26,
    },
  );
  assert.equal(r.status, 0, r.stderr?.toString());
  return r.stdout;
}

/** A film's sound, one channel at 48 kHz, as its loudness (RMS) every 50 ms. */
function loudness(file: string): number[] {
  const r = spawnSync(ffmpeg(), ['-v', 'error', '-i', file, '-map', '0:a', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], { maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr?.toString());
  const x = new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.byteLength));
  const n = 2400;
  const out: number[] = [];
  for (let at = 0; at + n <= x.length; at += n) {
    let sum = 0;
    for (let i = at; i < at + n; i++) sum += x[i]! ** 2;
    out.push(Math.sqrt(sum / n));
  }
  return out;
}

/** A film's frames as 4:2:0 planes at a size (ffmpeg's bicubic where it is not the film's own). */
function frameList(file: string, w: number, h: number): Buffer[] {
  const r = spawnSync(ffmpeg(), ['-v', 'error', '-i', file, '-vf', `scale=${w}:${h}`, '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-'], { maxBuffer: 1 << 30 });
  assert.equal(r.status, 0, r.stderr?.toString());
  const size = (w * h * 3) / 2;
  const out: Buffer[] = [];
  for (let at = 0; at + size <= r.stdout.length; at += size) out.push(r.stdout.subarray(at, at + size));
  return out;
}

const psnr = (a: Buffer, b: Buffer) => {
  assert.equal(a.length, b.length, 'the same size');
  let se = 0;
  for (let k = 0; k < a.length; k++) se += (a[k]! - b[k]!) ** 2;
  return se ? +(10 * Math.log10((255 * 255) / (se / a.length))).toFixed(2) : 99;
};
