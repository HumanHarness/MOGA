// The five runs of bench/preview-frames/scenarios.mjs (four projects; 4k-three-clips at bake scale 0.5 and 1), built as
// that harness builds them: the same documents (edit 0, nothing edited here) and the same clips derived from one 1080p
// source (hue shifts and film grain, so no two clips compress alike). Clips are kept in out/bench/live-or-bake/media so
// the scripts of this folder share them.
import { heavyLadder } from './heavy-ladder.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const repo = path.resolve(import.meta.dirname, '../..');
export const FOOTAGE = path.join(repo, 'out/bench/Jellyfish_1080_10s_5MB.mp4');
export const FOOTAGE_SHA = '1d17815c748e974a9fad25d67d1901d0a2160fd6c7052640ac66670f64d67171';
const media = path.join(repo, 'out/bench/live-or-bake/media');

/** The runs, as the README of bench/preview-frames names them. */
export const RUNS = [
  { scenario: '4k-three-clips', scale: 0.5 },
  { scenario: '4k-three-clips', scale: 1 },
  { scenario: '1080-grid', scale: 1 },
  { scenario: 'code-nested-camera', scale: 1 },
  { scenario: 'long-groups', scale: 1 },
];
/** The sample project's promo film (examples/sample, moga-promo: 60 fps, 94 s, a camera with depth of field and motion
 * blur), played as the Studio plays it on macOS (fast motion blur) and with full motion blur. */
export const PROMO_RUNS = [
  { scenario: 'moga-promo', composition: 'moga-promo', theme: 'light', scale: 1, motion: 'fast' },
  { scenario: 'moga-promo', composition: 'moga-promo', theme: 'light', scale: 1, motion: 'full' },
];
/** A film made to drop frames step by step (heavy-ladder.mjs), at fast and full motion blur. */
export const HEAVY_RUNS = [
  { scenario: 'heavy-ladder', scale: 1, motion: 'fast' },
  { scenario: 'heavy-ladder', scale: 1, motion: 'full' },
];
export const runName = (r) => `${r.scenario}@${r.scale}${r.motion && r.motion !== 'fast' ? '-' + r.motion : ''}`;

let checked = false;
function clip(name, { w, h, hue = 0, grain = 8, secs = 10 }) {
  if (!checked) {
    assert.ok(fs.existsSync(FOOTAGE), `put the Jellyfish clip at ${FOOTAGE} (bench/preview-frames/compression.md)`);
    assert.equal(createHash('sha256').update(fs.readFileSync(FOOTAGE)).digest('hex'), FOOTAGE_SHA);
    fs.mkdirSync(media, { recursive: true });
    checked = true;
  }
  const out = path.join(media, name);
  if (!fs.existsSync(out)) {
    // prettier-ignore
    execFileSync('nice', ['ffmpeg', '-loglevel', 'error', '-stream_loop', '-1', '-i', FOOTAGE, '-t', String(secs),
      '-vf', `scale=${w}:${h}:flags=bicubic,hue=h=${hue},noise=alls=${grain}:allf=t`, '-an', '-threads', '2',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', out + '.part.mp4']);
    fs.renameSync(out + '.part.mp4', out);
  }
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

/** Writes the project of a scenario (its media hard-linked) into `dir` and returns its composition's document. */
export function makeProject(dir, scenario) {
  if (scenario === 'moga-promo') {
    fs.cpSync(path.join(repo, 'examples/sample'), dir, { recursive: true });
    // as it was in JSON, which this bench's scenarios are written in
    fs.rmSync(path.join(dir, 'compositions'), { recursive: true });
    fs.cpSync(path.join(repo, 'test/fixtures/json-projects/sample'), dir, { recursive: true });
    return JSON.parse(fs.readFileSync(path.join(dir, 'compositions/moga-promo.json'), 'utf8'));
  }
  if (scenario === 'heavy-ladder') {
    for (const f of ['media', 'compositions']) fs.mkdirSync(path.join(dir, f), { recursive: true });
    fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: scenario }));
    const doc = heavyLadder();
    fs.writeFileSync(path.join(dir, 'compositions', 'film.json'), JSON.stringify(doc));
    return doc;
  }
  const s = SCENARIOS[scenario]();
  for (const f of ['media', 'compositions']) fs.mkdirSync(path.join(dir, f), { recursive: true });
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: scenario }));
  for (const [to, from] of Object.entries(s.files)) fs.linkSync(from, path.join(dir, 'media', to));
  const doc = s.doc(0);
  fs.writeFileSync(path.join(dir, 'compositions', 'film.json'), JSON.stringify(doc));
  return doc;
}

/** The frame budget's three classes of a second (docs: 预览：何时实时播放，何时烘焙). */
export function classify(p95, fps) {
  const budget = 1000 / fps;
  return p95 <= 0.6 * budget ? 'light' : p95 <= budget ? 'edge' : 'heavy';
}
export const quantile = (xs, q) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * q))];
};
export const round = (v, d = 2) => (v == null ? v : +v.toFixed(d));
