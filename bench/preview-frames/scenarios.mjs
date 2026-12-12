// Frame preview off vs on, on projects shaped like real work, through the real WebKit stage and native capture:
//   MOGA_CAPTURE_VIEWS=1 node --expose-gc bench/preview-frames/scenarios.mjs <footage.mp4> [scenario...] [--edits N] [--keep GiB] [--scale S]
// <footage.mp4> is any 1080p clip (compression.md uses Jellyfish, SHA-256 1d17815c…). The harness derives 4K and 1080p
// clips from it (hue shifts and film grain, so no two clips compress alike), builds the projects in a temporary folder
// and removes it at the end.
//
// Per scenario and mode it measures, as Studio drives them (fast motion blur, a 16 GiB budget or --keep GiB, frames baked at
// --scale S of the composition, default 1: Studio bakes at the share of it the window shows, bakeScaleFor in
// core/bake-scale.ts, so a 4K film in a 1920 × 1080 window at 1x bakes at 0.5):
// - cold: the first full bake (wall time, frames drawn, video encodes, bytes on disk);
// - scrub: a jump to a baked frame until the baked picture shows, then a jump back to it (RAM or decoded segment);
// - edit: after each edit, the time until the frame at the playhead shows baked again, then the background refill;
// - memory: this process (heap after GC, RSS), the capture helper and the stage's WebKit, sampled through the edits,
//   with the growth per edit over the second half of them;
// - play: two seconds of playback from the edited stretch, counting pictures painted from the cache.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { webkit } from 'playwright';

const args = process.argv.slice(2);
const footage = path.resolve(args.find((a) => a.endsWith('.mp4')) ?? '');
assert.ok(
  fs.existsSync(footage),
  'usage: node --expose-gc bench/preview-frames/scenarios.mjs <footage.mp4> [scenario...] [--edits N] [--keep GiB] [--scale S]',
);
const editsAt = args.indexOf('--edits');
const EDITS = editsAt >= 0 ? Number(args[editsAt + 1]) : 16;
const keepAt = args.indexOf('--keep');
// GiB of disk the baked frames may take: Studio's default on a computer (preview-quality.ts bakeCache).
const KEEP = keepAt >= 0 ? Number(args[keepAt + 1]) : 16;
const scaleAt = args.indexOf('--scale');
// The share of the composition's size frames are baked at: one of BAKE_SCALES, as the window gives it in Studio.
const SCALE = scaleAt >= 0 ? Number(args[scaleAt + 1]) : 1;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-scenarios-'));
process.env.MOGA_HOME = path.join(tmp, 'home');
delete process.env.MOGA_FRAME_PREVIEW;
const { BAKE_SCALES, bakeScaleOf, previewScaleOf } = await import('../../core/bake-scale.ts');
const { bakeVariant } = await import('../../core/bake-key.ts');
assert.ok(BAKE_SCALES.includes(SCALE), `--scale must be one of ${BAKE_SCALES.join(', ')}`);
const { createContext } = await import('../../ops/context.ts');
const { registry } = await import('../../ops/registry.ts');
const { capture, stopCapture } = await import('../../ops/capture-mac.ts');
const { createStageHandler, listen } = await import('../../ops/stage-server.ts');
const gc = globalThis.gc ?? (() => {});

// ------------------------------------------------------------------ footage
const media = path.join(tmp, 'media-cache');
fs.mkdirSync(media);
function clip(name, { w, h, hue = 0, grain = 8, secs = 10 }) {
  const out = path.join(media, name);
  if (!fs.existsSync(out))
    execFileSync('nice', [
      'ffmpeg',
      '-loglevel',
      'error',
      '-stream_loop',
      '-1',
      '-i',
      footage,
      '-t',
      String(secs),
      '-vf',
      `scale=${w}:${h}:flags=bicubic,hue=h=${hue},noise=alls=${grain}:allf=t`,
      '-an',
      '-threads',
      '2',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      out,
    ]);
  return out;
}
// prettier-ignore
const codePage = {
  particles: '<canvas id=c width=640 height=360></canvas><script>const g=c.getContext("2d");window.seek=t=>{g.fillStyle="#0b1020";g.fillRect(0,0,640,360);for(let i=0;i<400;i++){const a=i*2.39996+t*0.6,r=8+i*0.4;g.fillStyle=`hsl(${(i*7+t*90)%360} 80% 60%)`;g.beginPath();g.arc(320+Math.cos(a)*r,180+Math.sin(a)*r*0.55,2.5,0,7);g.fill()}}</script>',
  counter: '<div id=n style="font:700 120px/1 system-ui;color:#fff;text-align:center;padding-top:40px"></div><script>window.seek=t=>{n.textContent=(t*1234.5).toFixed(0).replace(/\\B(?=(\\d{3})+(?!\\d))/g,",")}</script>',
  chart: '<svg id=s viewBox="0 0 400 200" width=640 height=320><polyline id=p fill=none stroke="#7cf" stroke-width=3 /></svg><script>window.seek=t=>{let d="";for(let x=0;x<=400;x+=8)d+=x+","+(100+60*Math.sin(x/40+t*2)*Math.cos(t+x/90))+" ";p.setAttribute("points",d)}</script>',
};

// ------------------------------------------------------------------ scenarios
// Each has a document for edit i (every edit draws something not seen before, so nothing is cached for it yet) and the
// frame at the playhead while editing.
const hue = (i) => '#' + ((Math.imul(i + 1, 2654435761) >>> 8) & 0xffffff).toString(16).padStart(6, '0');
const SCENARIOS = {
  '4k-three-clips': () => {
    const [a, b, c] = [0, 120, 240].map((hue, i) => clip(`4k-${i}.mp4`, { w: 3840, h: 2160, hue }));
    return {
      files: { 'a.mp4': a, 'b.mp4': b, 'c.mp4': c },
      at: 150,
      doc: (i) => ({
        version: 2,
        meta: { width: 3840, height: 2160, fps: 30, duration: 10, background: '#000000' },
        elements: [
          { id: 'a', type: 'video', props: { src: '/media/a.mp4', x: 1920, y: 1080, w: 3840, h: 2160 } },
          {
            id: 'b',
            type: 'video',
            start: 2,
            end: 8,
            props: { src: '/media/b.mp4', x: 2900, y: 700, w: 1280, h: 720 },
            anim: [{ prop: 'x', at: 0, from: 3300, to: 2900, ease: 'outCubic', dur: 1 }],
          },
          {
            id: 'c',
            type: 'video',
            start: 6,
            end: 10,
            props: { src: '/media/c.mp4', x: 1920, y: 1080, w: 3840, h: 2160 },
            anim: [{ prop: 'opacity', at: 0, from: 0, to: 1, dur: 1 }],
          },
          { id: 'title', type: 'text', props: { x: 1920, y: 300, text: 'Three 4K clips', fontSize: 140, color: '#ffffff' } },
          { id: 'bar', type: 'shape', start: 3, end: 7, props: { x: 1100, y: 1850, w: 1800, h: 180, fill: hue(i) } },
          { id: 'name', type: 'text', start: 3, end: 7, props: { x: 1100, y: 1850, text: 'Lower third ' + i, fontSize: 80, color: '#ffffff' } },
        ],
      }),
    };
  },
  '1080-grid': () => {
    const clips = [0, 90, 180, 270].map((hue, i) => clip(`hd-${i}.mp4`, { w: 1920, h: 1080, hue }));
    return {
      files: Object.fromEntries(clips.map((f, i) => [`q${i}.mp4`, f])),
      at: 135,
      doc: (i) => ({
        version: 2,
        meta: { width: 1920, height: 1080, fps: 30, duration: 10, background: '#101010' },
        elements: [
          ...clips.map((_, q) => ({
            id: 'q' + q,
            type: 'video',
            props: { src: `/media/q${q}.mp4`, x: 480 + (q % 2) * 960, y: 270 + Math.floor(q / 2) * 540, w: 960, h: 540 },
          })),
          // A highlight that moves over the whole film; the edit moves its middle keyframe.
          {
            id: 'focus',
            type: 'shape',
            props: { x: 480, y: 270, w: 940, h: 520, fill: 'transparent', stroke: '#ffeb3b', strokeWidth: 8 },
            anim: [
              { prop: 'x', at: 0, from: 480, to: 1440, ease: 'inOutQuad', dur: 4 },
              { prop: 'y', at: 4, from: 270, to: 790 + i * 3, ease: 'inOutQuad', dur: 1 },
              { prop: 'x', at: 6, from: 1440, to: 480, ease: 'inOutQuad', dur: 4 },
            ],
          },
          { id: 'title', type: 'text', props: { x: 960, y: 540, text: 'Four 1080p clips', fontSize: 72, color: '#ffffff' } },
        ],
      }),
    };
  },
  'code-nested-camera': () => {
    const bg = clip('hd-bg.mp4', { w: 1920, h: 1080, hue: 30, grain: 4 });
    return {
      files: { 'bg.mp4': bg },
      at: 105,
      doc: (i) => ({
        version: 2,
        meta: { width: 1920, height: 1080, fps: 30, duration: 10, background: '#000000' },
        camera: { props: { zoom: 1 }, anim: [{ prop: 'zoom', at: 0, from: 1, to: 1.15, ease: 'inOutQuad', dur: 10 }] },
        elements: [
          { id: 'bg', type: 'video', props: { src: '/media/bg.mp4', x: 960, y: 540, w: 1920, h: 1080, opacity: 0.5 } },
          { id: 'particles', type: 'code', props: { html: codePage.particles, x: 500, y: 300, w: 640, h: 360 } },
          { id: 'counter', type: 'code', start: 1, end: 9, props: { html: codePage.counter, x: 1420, y: 300, w: 640, h: 240 } },
          { id: 'chart', type: 'code', props: { html: codePage.chart, x: 960, y: 800, w: 640, h: 320 } },
          { id: 'card', type: 'composition', start: 2, end: 6, props: { composition: 'card', x: 1500, y: 800, w: 640, h: 360 } },
        ],
        precomps: {
          card: {
            version: 2,
            meta: { width: 640, height: 360, fps: 30, duration: 4 },
            elements: [
              { id: 'panel', type: 'shape', props: { x: 320, y: 180, w: 600, h: 320, fill: hue(i), radius: 24 } },
              {
                id: 'label',
                type: 'text',
                props: { x: 320, y: 180, text: 'Nested card', fontSize: 48, color: '#ffffff' },
                anim: [{ prop: 'y', at: 0, from: 220, to: 180, ease: 'outCubic', dur: 0.6 }],
              },
            ],
          },
        },
      }),
    };
  },
  'long-groups': () => {
    const clips = [0, 60, 120, 180, 240, 300].map((hue, i) => clip(`hd-g${i}.mp4`, { w: 1920, h: 1080, hue }));
    return {
      files: Object.fromEntries(clips.map((f, i) => [`g${i}.mp4`, f])),
      at: 25 * 30,
      doc: (i) => ({
        version: 2,
        meta: { width: 1920, height: 1080, fps: 30, duration: 60, background: '#000000' },
        elements: clips.map((_, g) => ({
          id: 'scene' + g,
          type: 'composition',
          start: g * 10,
          end: g * 10 + 10,
          ...(g ? { transition: { type: 'fade', dur: 0.5 } } : {}),
          elements: [
            { id: `v${g}`, type: 'video', props: { src: `/media/g${g}.mp4`, x: 960, y: 540, w: 1920, h: 1080 } },
            {
              id: `t${g}`,
              type: 'text',
              props: { x: 960, y: 900, text: `Scene ${g + 1}` + (g === 2 && i ? ` (edit ${i})` : ''), fontSize: 64, color: '#ffffff' },
            },
          ],
        })),
      }),
    };
  },
};

// ------------------------------------------------------------------ memory
const startPids = new Set(processes().map((p) => p.pid));
function processes() {
  return execFileSync('ps', ['-Ao', 'pid=,ppid=,rss=,command='])
    .toString()
    .split('\n')
    .flatMap((line) => {
      const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/);
      return m ? [{ pid: +m[1], ppid: +m[2], rss: +m[3] * 1024, command: m[4] }] : [];
    });
}
function memory() {
  gc();
  const all = processes();
  const mib = (b) => +(b / 2 ** 20).toFixed(1);
  const sum = (f) => mib(all.filter(f).reduce((n, p) => n + p.rss, 0));
  const { heapUsed, rss } = process.memoryUsage();
  return {
    nodeHeap: mib(heapUsed),
    nodeRss: mib(rss),
    capture: sum((p) => /moga-capture/.test(p.command)),
    // The stage's browser (Playwright's WebKit) and the WebKit processes started since the harness began (the
    // capture helper's pages run in the system's WebKit services).
    stageWebKit: sum((p) => /ms-playwright/.test(p.command)),
    captureWebKit: sum((p) => !startPids.has(p.pid) && /com\.apple\.WebKit\./.test(p.command)),
  };
}
const slope = (xs, key) => {
  const half = xs.slice(Math.floor(xs.length / 2));
  if (half.length < 2) return 0;
  const n = half.length,
    mx = half.reduce((s, x) => s + x.edit, 0) / n,
    my = half.reduce((s, x) => s + x[key], 0) / n;
  const num = half.reduce((s, x) => s + (x.edit - mx) * (x[key] - my), 0);
  const den = half.reduce((s, x) => s + (x.edit - mx) ** 2, 0);
  return +(num / den).toFixed(2);
};
const med = (xs) => (xs.length ? +[...xs].sort((a, b) => a - b)[xs.length >> 1].toFixed(1) : null);
const dirBytes = (d) =>
  fs.existsSync(d)
    ? fs.readdirSync(d, { recursive: true }).reduce((n, f) => n + (fs.statSync(path.join(d, f)).isFile() ? fs.statSync(path.join(d, f)).size : 0), 0)
    : 0;

// ------------------------------------------------------------------ run
const wanted = args.filter((a) => SCENARIOS[a]);
const report = [];
let browser;
try {
  assert.ok(capture(), 'native capture helper unavailable');
  browser = await webkit.launch();
  for (const name of wanted.length ? wanted : Object.keys(SCENARIOS)) {
    const s = SCENARIOS[name]();
    for (const framePreview of [false, true]) {
      const dir = path.join(tmp, `${name}-${framePreview ? 'on' : 'off'}`);
      for (const f of ['media', 'compositions']) fs.mkdirSync(path.join(dir, f), { recursive: true });
      fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name }));
      for (const [to, from] of Object.entries(s.files)) fs.linkSync(from, path.join(dir, 'media', to));
      const ctx = createContext(dir);
      const server = await listen(createStageHandler(ctx.project), 0);
      const base = 'http://127.0.0.1:' + server.address().port;
      const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
      try {
        // The stage keys its baked seconds by the same motion level and size the bake uses, as Studio sets them.
        await page.goto(base + '/runtime/stage.html?motion=fast');
        const look = { composition: 'film', scale: SCALE, previewScale: 1, motion: 'fast', keep: KEEP, framePreview };
        const put = (i) => registry.run('put_composition', { name: 'film', composition: s.doc(i) }, ctx);
        const status = () => registry.run('bake_status', { ...look, keys: true }, ctx);
        // As Studio (bake-preview.ts handKeys): the stage plays a second baked only by the key the server worked out for
        // it (#983), so hand it every second's key, and in frame preview each part's, before the parts themselves.
        const sync = async () => {
          const st = await status();
          const theme = ctx.project.compiled({ composition: 'film' }).meta.theme || 'light';
          const variant = bakeVariant(theme, look.motion, bakeScaleOf(SCALE), previewScaleOf(look.previewScale), '');
          const seconds = st.segments ?? (st.frameParts && Object.fromEntries(st.frameParts.map((p) => [p.second, p.segment])));
          if (seconds) await page.evaluate((keys) => window.MOGA.refreshBake(keys), { variant, seconds });
          if (framePreview) await page.evaluate((parts) => window.MOGA.frameParts(parts), st.frameParts ?? []);
          return st;
        };
        const load = async (n) => {
          const { doc, tokens } = await (await fetch(base + '/api/stage?composition=film')).json();
          await page.evaluate(
            ({ doc, tokens, t, scale }) => (window.MOGA.setBakeScale(scale), window.MOGA.load(doc, tokens, { live: true, previewScale: 1, at: t, wait: 5000 })),
            {
              doc,
              tokens,
              t: n / 30,
              scale: SCALE,
            },
          );
          return sync();
        };
        // Jump to frame n and wait (up to 20 s) for the baked picture.
        const show = async (n, limit = 20000) => {
          const t = performance.now();
          await page.evaluate((t) => void window.MOGA.scrub(t), n / 30);
          await page.waitForFunction(() => document.querySelector('canvas.baked')?.style.display === '', {}, { polling: 'raf', timeout: limit });
          return performance.now() - t;
        };
        await put(0);
        const frames = ctx.project.compiled({ composition: 'film' }).frames;
        let t = performance.now();
        const cold = await registry.run('bake', look, ctx);
        const coldMs = performance.now() - t;
        const coldBytes = dirBytes(path.join(dir, 'out/baked'));
        await load(0);
        const memorySamples = [{ edit: 0, ...memory() }];
        const jumpMs = [],
          backMs = [];
        for (const n of [0.1, 0.35, 0.6, 0.85].map((f) => Math.floor(f * frames))) {
          try {
            jumpMs.push(await show(n));
            await show(n + 1);
            backMs.push(await show(n));
          } catch {
            jumpMs.push(Infinity);
          }
        }
        // Edits at the playhead: the frame shows baked again, then the stretch refills in the background.
        const editMs = [],
          refillMs = [],
          refillFrames = [],
          refillEncodes = [];
        for (let i = 1; i <= EDITS; i++) {
          await put(i);
          await load(s.at);
          t = performance.now();
          if (framePreview) {
            const st = await status();
            const part = st.frameParts?.[Math.floor(s.at / 30)];
            await registry.run('bake', { ...look, frame: s.at, ...(part ? { expectedSegment: part.segment } : {}) }, ctx);
          } else await registry.run('bake', { ...look, seconds: [Math.floor(s.at / 30)] }, ctx);
          await sync();
          try {
            await show(s.at);
            editMs.push(performance.now() - t);
          } catch {
            editMs.push(Infinity);
          }
          t = performance.now();
          // As Studio refills (bake-preview.ts): the playhead with each bake, the seconds from it to the end first.
          const seconds = Math.ceil(frames / 30),
            from = Math.floor(s.at / 30);
          const order = [...Array.from({ length: seconds - from }, (_, j) => from + j), ...Array.from({ length: from }, (_, j) => j)];
          const fill = await registry.run('bake', { ...look, seconds: order, playhead: s.at / 30 }, ctx);
          refillMs.push(performance.now() - t);
          refillFrames.push(fill.drawn ?? 0);
          refillEncodes.push(fill.encodes ?? 0);
          await sync();
          if (i % 4 === 0 || i === EDITS) memorySamples.push({ edit: i, ...memory() });
        }
        // Two seconds of playback from just before the edited frame.
        await show(Math.max(0, s.at - 15)).catch(() => {});
        const play = await page.evaluate(
          async (from) => {
            let cached = 0,
              live = 0;
            const sample = () => {
              if (document.querySelector('canvas.baked')?.style.display === '') cached++;
              else live++;
              window.probe = requestAnimationFrame(sample);
            };
            window.probe = requestAnimationFrame(sample);
            await window.MOGA.play(from);
            await new Promise((r) => setTimeout(r, 2000));
            cancelAnimationFrame(window.probe);
            window.MOGA.pause();
            return { cached, live };
          },
          Math.max(0, s.at - 15) / 30,
        );
        const row = {
          scenario: name,
          framePreview,
          scale: SCALE,
          frames,
          cold: { ms: Math.round(coldMs), drawn: cold.drawn, encodes: cold.encodes, mib: +(coldBytes / 2 ** 20).toFixed(1) },
          scrub: { jumpMs: med(jumpMs), backMs: med(backMs), timeouts: jumpMs.filter((x) => x === Infinity).length },
          edit: {
            toCachedMs: med(editMs),
            timeouts: editMs.filter((x) => x === Infinity).length,
            refillMs: med(refillMs),
            refillFrames: med(refillFrames),
            refillEncodes: med(refillEncodes),
          },
          disk: { mib: +(dirBytes(path.join(dir, 'out/baked')) / 2 ** 20).toFixed(1) },
          play,
          memory: {
            samples: memorySamples,
            perEditMiB: Object.fromEntries(['nodeHeap', 'nodeRss', 'capture', 'stageWebKit', 'captureWebKit'].map((k) => [k, slope(memorySamples, k)])),
          },
        };
        report.push(row);
        console.error(
          JSON.stringify({
            scenario: name,
            framePreview,
            scale: SCALE,
            cold: row.cold,
            scrub: row.scrub,
            edit: row.edit,
            disk: row.disk,
            play,
            perEditMiB: row.memory.perEditMiB,
          }),
        );
      } finally {
        await page.close();
        server.close();
        await ctx.renderer?.close?.();
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  }
  console.log(JSON.stringify({ footage: createHash('sha256').update(fs.readFileSync(footage)).digest('hex'), edits: EDITS, scale: SCALE, report }, null, 1));
} finally {
  await browser?.close();
  stopCapture();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
