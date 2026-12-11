// node bench/preview-frames/key-strategies.mjs [--rich]: per-frame keys, FilmCraft-style segment keys and per-frame
// keys with group window reuse (hybrid), on the same edits of a 1080p, 1800-frame film: key time after the edit and
// frames invalidated.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const repo = path.resolve(import.meta.dirname, '../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-st-'));
process.env.MOGA_HOME = path.join(tmp, 'home');
const { createContext } = await import(repo + '/ops/context.ts');
const { registry } = await import(repo + '/ops/registry.ts');
const { bakeFrameKeyer, fingerprint } = await import(repo + '/core/bake-key.ts');
const MG = await import(repo + '/core/core.ts');
const { forgetReusedFrameKeys } = await import(repo + '/core/frame-keyer.ts');
const dir = path.join(tmp, 'p');
for (const f of ['media', 'compositions']) fs.mkdirSync(path.join(dir, f), { recursive: true });
fs.writeFileSync(path.join(dir, 'moga.json'), '{"name":"st"}');
fs.writeFileSync(path.join(dir, 'media/take.mp4'), Buffer.alloc(9));
const secs = 60;
// --rich adds what flat-only reuse skipped: a camera that focuses on an element, an inline group with a transition
// and a nested composition.
const rich = process.argv.includes('--rich');
const extras = rich
  ? {
      camera: { props: { lens: 900, aperture: 16, focus: '@t3' } },
      precomps: {
        lower: {
          version: 2,
          meta: { width: 1920, height: 1080, fps: 30, duration: 10 },
          elements: [
            { id: 'bar', type: 'shape', props: { x: 960, y: 980, w: 1600, h: 90, fill: '#000' }, anim: [{ prop: 'x', at: 0, from: 900, to: 1020, dur: 10 }] },
          ],
        },
      },
    }
  : {};
const richElements = rich
  ? [
      {
        id: 'grp',
        type: 'composition',
        start: 30,
        end: 50,
        transition: { type: 'fade', dur: 1 },
        elements: [{ id: 'g0', type: 'text', props: { x: 400, y: 400, text: 'Chapter' } }],
      },
      { id: 'lower', type: 'composition', start: 5, end: 15, props: { composition: 'lower' } },
    ]
  : [];
const film = (o = {}) => ({
  version: 2,
  meta: { width: 1920, height: 1080, fps: 30, duration: secs, background: '#182437' },
  ...extras,
  elements: [
    ...richElements,
    { id: 'clip', type: 'video', props: { src: '/media/take.mp4', x: 960, y: 540, w: 1920, h: 1080 } },
    ...Array.from({ length: 30 }, (_, i) => ({
      id: 't' + i,
      type: 'shape',
      props: { x: 90 + i * 22, y: 210 + i * 17, w: 60, h: 40, fill: '#fa9412' },
      anim: i % 3 ? [] : [{ prop: 'y', at: 0, from: 200, to: 600, ease: 'inOutQuad', dur: secs }],
    })),
    { id: 'title', type: 'text', props: { x: 600, y: 900, text: 'Frame preview', fontSize: 56 } },
    {
      id: 'mark',
      type: 'shape',
      props: { x: 10, y: 64, w: 8, h: 24, fill: '#0f0' },
      anim: o.mark ?? [{ prop: 'x', at: 1, from: 10, to: 100, ease: 'linear', dur: 2 }],
    },
    {
      id: 'badge',
      type: 'shape',
      start: 20,
      end: 24,
      props: { x: 300, y: 300, w: 80, h: 80, fill: o.badge ?? '#fff' },
      anim: [{ prop: 'x', at: 1, from: 300, to: 500, ease: 'outCubic', dur: o.badgeDur ?? 2 }],
    },
  ],
});
const ctx = createContext(dir);
const snap = async (doc) => {
  await registry.run('put_composition', { name: 'film', composition: doc }, ctx);
  return ctx.project.compiled({ composition: 'film' });
};
// FilmCraft-like (root group only): cut at every layer edge, hash each segment's layer documents (keyframes as data), start relative to the cut.
function segmentKeys(c) {
  const g = c.groups[0];
  const edges = new Set([0, c.frames]);
  for (const l of g.layers) {
    edges.add(Math.max(0, l.startFrame));
    edges.add(Math.min(c.frames, l.endFrame));
  }
  const cuts = [...edges].sort((a, b) => a - b);
  const keys = Array.from({ length: c.frames });
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [a, b] = [cuts[i], cuts[i + 1]];
    if (a >= b) continue;
    const live = g.layers.filter((l) => l.startFrame <= a && l.endFrame >= b);
    const k = fingerprint([c.meta, c.tokens, b - a, live.map(({ start: _s, end: _e, startFrame, endFrame: _f, ...l }) => [l, startFrame - a])]);
    for (let n = a; n < b; n++) keys[n] = k + ':' + (n - a);
  }
  return keys;
}
const med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
const ns = (c) => Array.from({ length: c.frames }, (_, n) => n);
const diff = (a, b) => a.reduce((s, k, i) => s + (k !== b[i]), 0);
// Ground truth: frames whose evaluated layer props differ (what a cold render would change).
const truth = (a, b) =>
  ns(a).reduce((s, n) => {
    const t = n / 30;
    const pa = JSON.stringify(a.groups[0].layers.filter((l) => MG.layerLive(l, a.groups[0], t)).map((l) => [l.id, MG.layerProps(l, t - l.start, a)]));
    const pb = JSON.stringify(b.groups[0].layers.filter((l) => MG.layerLive(l, b.groups[0], t)).map((l) => [l.id, MG.layerProps(l, t - l.start, b)]));
    return s + (pa !== pb);
  }, 0);
const edits = {
  'one middle keyframe (frame 45 only)': [
    {},
    {
      mark: [
        { prop: 'x', at: 1, from: 10, to: 100, ease: 'linear', dur: 2 },
        { prop: 'y', at: '44f', from: 64, to: 80, ease: 'linear', dur: 1 / 30 },
        { prop: 'y', at: '45f', from: 80, to: 64, ease: 'linear', dur: 1 / 30 },
      ],
    },
  ],
  'end value 100 → 200 (1–3 s, then holds)': [{}, { mark: [{ prop: 'x', at: 1, from: 10, to: 200, ease: 'linear', dur: 2 }] }],
  'short layer (20–24 s) curve 2 s → 3 s': [{}, { badgeDur: 3 }],
  'short layer fill only': [{}, { badge: '#f00' }],
};
const out = [];
for (const [name, [a, b]] of Object.entries(edits)) {
  const ca = await snap(film(a));
  const cb = await snap(film(b));
  const keys = (c) => ns(c).map(bakeFrameKeyer(c, 'light'));
  forgetReusedFrameKeys();
  const fa = keys(ca);
  forgetReusedFrameKeys();
  const fb = keys(cb);
  const sa = segmentKeys(ca),
    sb = segmentKeys(cb);
  const tf = [],
    ts = [],
    th = [];
  let hb;
  for (let i = 0; i < 9; i++) {
    forgetReusedFrameKeys();
    let s = performance.now();
    keys(cb);
    tf.push(performance.now() - s);
    s = performance.now();
    segmentKeys(cb);
    ts.push(performance.now() - s);
    forgetReusedFrameKeys();
    keys(ca);
    s = performance.now();
    hb = keys(cb);
    th.push(performance.now() - s);
  }
  if (diff(hb, fb)) throw new Error('hybrid keys differ from cold keys: ' + name);
  out.push({
    edit: name,
    changedFrames: truth(ca, cb),
    perFrame: { invalidated: diff(fa, fb), ms: +med(tf).toFixed(2) },
    segment: { invalidated: diff(sa, sb), ms: +med(ts).toFixed(2) },
    hybrid: { invalidated: diff(fa, hb), ms: +med(th).toFixed(2) },
  });
}
console.log(JSON.stringify(out, null, 1));
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
