// Bind TLC's observation classes to actual preview, PNG-render and one-second keys.
// Every oracle image is decoded from a new project with an empty render cache.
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
import { check } from '../tlc.mjs';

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
const revisions = [['rest', scene()]];
for (const [prop, rest, peak] of [
  ['x', 32, 52],
  ['y', 32, 48],
  ['scale', 1, 1.5],
  ['anchorX', 0, 7],
  ['anchorY', 0, 5],
  ['opacity', 1, 0.25],
  ['rotate', 0, 45],
  ['fill', '#ffc600', '#8000ff'],
])
  revisions.push([prop, scene({ anim: pulse(prop, rest, peak) })]);
revisions.push(['xyScale', scene({ anim: [...pulse('x', 32, 52), ...pulse('y', 32, 48), ...pulse('scale', 1, 1.5)] })]);
revisions.push(['removeReturn', scene({ anim: pulse('x', 32, 52).slice(0, 1) })]);
for (const ease of ['linear', 'inQuad']) {
  const anim = [
    { prop: 'x', at: '1f', from: 32, to: 64, ease, dur: 0.75 },
    { prop: 'x', at: '5f', to: 45, ease: 'linear', dur: 0.5 },
  ];
  revisions.push([ease, scene({ anim })]);
}
revisions.push(['trim', scene({ start: '2f', end: '6f' })], ['move', scene({ start: '3f', end: '7f' })], ['order', film([box, plate])]);
for (const color of ['red', 'blue']) {
  revisions.push([
    color,
    film([
      plate,
      { ...box, type: 'code', start: '2f', end: '6f', props: { x: 32, y: 32, w: 20, h: 12, html: '<body style="background:' + color + '"></body>' } },
    ]),
  ]);
}
for (const peak of [32, 52]) {
  revisions.push([
    'nested' + peak,
    film([{ id: 'inner', type: 'composition', props: { composition: 'child', rate: 0.5, x: 48, y: 32 } }]),
    scene({ anim: pulse('x', 32, peak) }),
  ]);
  revisions.push(['camera' + peak, { ...scene({ anim: pulse('x', 32, peak) }), camera: { props: { lens: 1200, motionBlur: 180 } } }]);
  revisions.push(['shutter' + peak, scene({ motionBlur: 180, anim: pulse('x', 32, peak) })]);
}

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
for (const prop of ['x', 'y', 'scale', 'anchorX', 'anchorY', 'opacity', 'rotate', 'fill', 'order']) changed('rest', prop);
changed('x', 'xyScale');
changed('x', 'removeReturn');
for (const [a, b] of [
  ['linear', 'inQuad'],
  ['trim', 'move'],
  ['red', 'blue'],
  ['nested32', 'nested52'],
  ['camera32', 'camera52'],
])
  changed(a, b);
const [a, b] = shutter.values();
assert.equal(a.mutant, b.mutant);
assert.notEqual(a.picture, b.picture);
assert.notEqual(a.key, b.key);

const tuple = (...flags) => '<<' + flags.map((v) => (v ? 'TRUE' : 'FALSE')).join(', ') + '>>';
const segments = new Set();
for (const [j, a] of seconds.entries()) {
  for (const b of seconds.slice(j)) {
    for (let x = 0; x < 4; x++)
      for (let y = x + 1; y < 4; y++) {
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
console.log(revisions.length, 'cold revisions,', pairs, 'address pairs,', observed.size, 'observation classes');
for (const f of ['FrameCache.tla', 'Sound.cfg', 'NoShutter.cfg', 'NoCurve.cfg', 'LateLabel.cfg', 'Segment.tla', 'Pinned.cfg', 'Unpinned.cfg', 'Incomplete.cfg'])
  fs.copyFileSync(path.join(import.meta.dirname, f), path.join(root, f));
fs.writeFileSync(
  path.join(root, 'Observations.tla'),
  '---- MODULE Observations ----\nObserved == {' + [...observed].join(', ') + '}\nSegments == {' + [...segments].join(', ') + '}\n====\n',
);
check(root, 'FrameCache', { Sound: 'pass', NoShutter: 'HitIsCurrent', NoCurve: 'HitIsCurrent', LateLabel: 'HitIsCurrent' }, [
  { module: 'Segment', expect: { Pinned: 'pass', Unpinned: 'PublishedSecond', Incomplete: 'PublishedSecond' } },
]);
