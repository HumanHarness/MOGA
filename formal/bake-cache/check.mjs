// Bind TLC's observation classes to actual preview, PNG-render and one-second keys.
// Every oracle image is decoded from a new project with an empty render cache. The revisions are the monkey's
// (test/monkey/catalogue.ts: random operations through the real registry, BAKE_MONKEY_STEPS of them, seed
// BAKE_MONKEY_SEED), plus five hand-made ones the negative controls need: a layer shutter and an ease, each with a
// mutant key that leaves it out.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { bakeFrameKeyer, bakeSegmentKeyer, projectBakeKeys } from '../../core/bake-key.ts';
import { compile, frameRange } from '../../core/core.ts';
import { createContext } from '../../ops/context.ts';
import { registry } from '../../ops/registry.ts';
import pixelmatch from 'pixelmatch';
import { frameKeys } from '../../ops/frame-keys.ts';
import { ROOT } from '../../test/monkey/catalogue.ts';
import { coldProject } from '../../test/monkey/cold.ts';
import { monkeyMedia } from '../../test/monkey/media.ts';
import { monkeyProject, random } from '../../test/monkey/project.ts';
import { check } from '../tlc.mjs';

process.env.MOGA_JSON_STAGE ??= '1'; // it draws JSON compositions

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bake-tlc-'));
process.env.MOGA_HOME = path.join(root, 'home');
process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
const meta = { width: 96, height: 64, fps: 4, duration: 2, background: '#ffffff' };
const box = { id: 'box', type: 'shape', props: { x: 32, y: 32, w: 20, h: 12, fill: '#ffc600' } };
const plate = { id: 'plate', type: 'shape', props: { x: 25, y: 30, w: 22, h: 18, fill: '#223344' } };
const film = (layers) => ({ version: 2, meta, elements: layers });
const scene = (extra = {}) => film([plate, { ...box, ...extra }]);
const pulse = (prop, rest, peak) => [
  { prop, at: '2f', from: rest, to: peak, ease: 'linear', dur: 0.25 },
  { prop, at: '3f', from: peak, to: rest, ease: 'linear', dur: 0.25 },
];
// rest: the same frames as an ease's before it starts, so one key is seen with and without its curve distinction
const revisions = [['rest', scene()]];
for (const ease of ['linear', 'inQuad']) {
  const anim = [
    { prop: 'x', at: '1f', from: 32, to: 64, ease, dur: 0.75 },
    { prop: 'x', at: '5f', to: 45, ease: 'linear', dur: 0.5 },
  ];
  revisions.push([ease, scene({ anim })]);
}
for (const peak of [32, 52]) revisions.push(['shutter' + peak, scene({ motionBlur: 180, anim: pulse('x', 32, peak) })]);

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const observations = { frame: [], render: [], segment: [] };
const seconds = [];
const shutter = new Map();
for (const [name, doc, child] of revisions) {
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name }));
  const ctx = createContext(dir);
  try {
    if (child) await registry.run('put_composition', { name: 'child', composition: child }, ctx);
    const target = { composition: 'film' };
    await registry.run('put_composition', { name: 'film', composition: doc }, ctx);
    const c = ctx.project.compiled(target);
    const r = await ctx.renderer.run(ctx.renderer.renderToCache(target, { range: frameRange(c), scale: 1, quality: 97, alpha: true, workers: 1 }));
    assert.equal(r.cached, 0);
    assert.equal(r.files.length, 8);
    const pixels = r.files.map((file) => digest(PNG.sync.read(fs.readFileSync(file)).data));
    const { frame, segment } = projectBakeKeys(c, c.meta.theme);
    // Exercise the public lookup again, with the second first, including a warmed segment memo.
    const again = projectBakeKeys(c, c.meta.theme);
    for (const s of [1, 0, 1]) assert.equal(segment(s), again.segment(s));
    let withoutShutter;
    if (name.startsWith('shutter')) {
      const sharp = structuredClone(doc);
      delete sharp.elements[1].motionBlur;
      withoutShutter = bakeFrameKeyer(compile(sharp, c.tokens), c.meta.theme);
    }
    let noCurve;
    if (name === 'linear' || name === 'inQuad') {
      const linear = structuredClone(doc);
      linear.elements[1].anim[0].ease = 'linear';
      noCurve = bakeFrameKeyer(compile(linear, c.tokens), c.meta.theme);
    }
    for (const [n, picture] of pixels.entries()) {
      const row = { name, n, key: frame(n), picture };
      row.curve = noCurve ? 'linear-' + noCurve(n) : row.key;
      row.mutant = withoutShutter ? 'sharp-' + withoutShutter(n) : row.key;
      observations.frame.push(row);
      observations.render.push({ name, n, key: path.basename(r.files[n]), picture });
      if (withoutShutter && n === 4) shutter.set(name, row);
    }
    const independent = bakeSegmentKeyer(c, c.meta.theme);
    for (const s of [0, 1]) {
      assert.equal(segment(s), independent(s));
      const pictures = pixels.slice(s * 4, s * 4 + 4);
      observations.segment.push({ name, n: s, key: segment(s), picture: pictures.join(',') });
      seconds.push({ key: segment(s), frames: pictures.map((picture, i) => ({ picture, key: frame(s * 4 + i) })) });
    }
  } finally {
    await ctx.renderer.close();
  }
}
// The monkey's revisions. A key seen again with other pixels is held to its first picture when they differ only in
// anti-aliased edges (as test/monkey-pixels.test.ts counts them): Chromium may composite an edge otherwise after a
// restack, which no key is meant to name.
const STEPS = Number(process.env.BAKE_MONKEY_STEPS ?? 40);
const { dir: mediaDir, files } = monkeyMedia();
const p = await monkeyProject(files);
const oracle = coldProject(p);
const firstPicture = { frame: new Map(), render: new Map() };
const same = (kind, key, png, picture) => {
  const before = firstPicture[kind].get(key);
  if (!before) return (void firstPicture[kind].set(key, { png, picture }), picture);
  if (before.picture === picture) return picture;
  const { width: w, height: h } = png;
  const edgesOnly = before.png.width === w && before.png.height === h && pixelmatch(before.png.data, png.data, null, w, h, { threshold: 0.1 }) === 0;
  return edgesOnly ? before.picture : picture;
};
let monkeyRevisions = 0;
try {
  const r = random(Number(process.env.BAKE_MONKEY_SEED ?? 7));
  for (let i = 0; i <= STEPS; i++) {
    const label = i === 0 ? 'the project as made' : (await p.step(r, i)).label;
    const name = 'monkey' + i;
    const c = p.ctx.project.compiled({ composition: ROOT });
    const ns = Array.from({ length: c.frames }, (_, n) => n);
    const { cached, pngs, pixels, bytes } = await oracle.render(label);
    assert.equal(cached, 0);
    assert.equal(pixels.length, ns.length);
    const theme = c.meta.theme ?? 'light';
    const { frame, segment } = projectBakeKeys(c, theme);
    const renderKeys = frameKeys(c, ns, { scale: 1, quality: 97, alpha: true, dir: p.dir });
    const shown = [];
    for (const n of ns) {
      // A preview key names no file stamp: it is held to one picture while the media bytes stay the same.
      const key = frame(n) + ' ' + bytes;
      const picture = same('frame', key, pngs[n], pixels[n]);
      shown.push({ picture, key });
      observations.frame.push({ name, n, key, picture });
      observations.render.push({ name, n, key: renderKeys[n], picture: same('render', renderKeys[n], pngs[n], pixels[n]) });
    }
    const fps = c.meta.fps;
    for (let s = 0; s * fps < c.frames; s++) {
      const inSecond = shown.slice(s * fps, s * fps + fps);
      const key = segment(s) + ' ' + bytes;
      observations.segment.push({ name, n: s, key, picture: inSecond.map((f) => f.picture).join(',') });
      seconds.push({ key, frames: inSecond });
    }
    monkeyRevisions++;
  }
} finally {
  await p.ctx.renderer.close();
  await oracle.close();
  p.remove();
  fs.rmSync(mediaDir, { recursive: true, force: true });
}

// Require a visible witness for each named edit. Equal cold frames cannot exercise a false hit.
function changed(left, right) {
  const before = observations.frame.filter((row) => row.name === left);
  const after = observations.frame.filter((row) => row.name === right);
  assert.equal(before.length, 8);
  assert.equal(after.length, 8);
  assert.ok(
    before.some((a, i) => a.picture !== after[i].picture),
    left + ' -> ' + right + ' changes no pixels',
  );
}
changed('rest', 'linear');
changed('linear', 'inQuad');
changed('shutter32', 'shutter52');
const [a, b] = shutter.values();
assert.equal(a.mutant, b.mutant);
assert.notEqual(a.picture, b.picture);
assert.notEqual(a.key, b.key);

const tuple = (...flags) => '<<' + flags.map((v) => (v ? 'TRUE' : 'FALSE')).join(', ') + '>>';
const segments = new Set();
for (const [j, a] of seconds.entries()) {
  for (const b of seconds.slice(j)) {
    const width = Math.min(a.frames.length, b.frames.length);
    for (let x = 0; x < width; x++)
      for (let y = x + 1; y < width; y++) {
        segments.add(
          tuple(
            a.key === b.key,
            a.frames[x].key === b.frames[x].key,
            a.frames[x].picture === b.frames[x].picture,
            a.frames[y].key === b.frames[y].key,
            a.frames[y].picture === b.frames[y].picture,
          ),
        );
      }
  }
}
const observed = new Set();
let pairs = 0;
for (const [kind, rows] of Object.entries(observations)) {
  for (const [i, a] of rows.entries()) {
    for (const b of rows.slice(i)) {
      const facts = [a.key === b.key, (a.mutant ?? a.key) === (b.mutant ?? b.key), (a.curve ?? a.key) === (b.curve ?? b.key), a.picture === b.picture];
      if (facts[0] && !facts[3]) console.error('False hit', kind, a.name, a.n, b.name, b.n);
      observed.add(tuple(...facts));
      pairs++;
    }
  }
}
console.log([...observed].sort().join(' '));
console.log(
  revisions.length + monkeyRevisions,
  `cold revisions (${monkeyRevisions} from the monkey),`,
  pairs,
  'address pairs,',
  observed.size,
  'observation classes',
);
for (const f of ['FrameCache.tla', 'Sound.cfg', 'NoShutter.cfg', 'NoCurve.cfg', 'LateLabel.cfg', 'Segment.tla', 'Pinned.cfg', 'Unpinned.cfg', 'Incomplete.cfg'])
  fs.copyFileSync(path.join(import.meta.dirname, f), path.join(root, f));
fs.writeFileSync(
  path.join(root, 'Observations.tla'),
  '---- MODULE Observations ----\nObserved == {' + [...observed].join(', ') + '}\nSegments == {' + [...segments].join(', ') + '}\n====\n',
);
check(root, 'FrameCache', { Sound: 'pass', NoShutter: 'HitIsCurrent', NoCurve: 'HitIsCurrent', LateLabel: 'HitIsCurrent' }, [
  { module: 'Segment', expect: { Pinned: 'pass', Unpinned: 'PublishedSecond', Incomplete: 'PublishedSecond' } },
]);
