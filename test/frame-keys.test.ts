// The frame cache's keys: a frame renders again when something that decides its pixels changed, and only then.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { compile, pathAt, type Doc, type Layer } from '../core/core.ts';
import { bakeFrameKeyer } from '../core/bake-key.ts';
import { createContext } from '../ops/context.ts';
import { frameKeys } from '../ops/frame-keys.ts';
import { registry } from '../ops/registry.ts';
import { jsonProject } from './helpers.ts';

const keysOf = (dir: string, composition: string) => {
  const ctx = createContext(dir);
  return () => {
    const c = ctx.project.compiled({ composition });
    return frameKeys(
      c,
      Array.from({ length: c.frames }, (_, n) => n),
      { scale: 1, quality: 90, dir },
    );
  };
};
const changed = (a: string[], b: string[]) => a.filter((k, n) => k !== b[n]).length;

test('an inline composition anchor only invalidates the frames it moves, including through a retimed composition element', () => {
  const meta = { width: 64, height: 48, fps: 4, duration: 3 };
  const group: Layer = {
    id: 'world',
    type: 'composition',
    start: 0.5,
    end: 2,
    elements: [{ id: 'picture', type: 'shape', props: { x: 25, y: 14, w: 12, h: 8 } }],
  };
  const child: Doc = { version: 2, meta, elements: [group] };
  const film: Doc = {
    version: 2,
    meta,
    precomps: { child },
    elements: [{ id: 'insert', type: 'composition', start: 1, end: 2.5, props: { composition: 'child' }, anim: [{ prop: 'in', from: 0.5, to: 0.5 }] }],
  };
  const keys = () => {
    const c = compile(film, {});
    const frames = Array.from({ length: c.frames }, (_, n) => n);
    return [frames.map(bakeFrameKeyer(c, 'light')), frameKeys(c, frames, { scale: 1, quality: 90 })];
  };
  const before = keys();
  group.anim = [{ prop: 'anchorX', at: 0.5, from: 32, to: 16, ease: 'linear', dur: 0.5 }];
  keys().forEach((after, i) =>
    assert.deepEqual(
      after.flatMap((key, n) => (key === before[i]![n] ? [] : [n])),
      [7, 8, 9],
    ),
  );
});

test('a picture replaced under the same name renders again where it shows, and nowhere else', () => {
  const dir = jsonProject('sample');
  const keys = keysOf(dir, 'promo');
  const before = keys();
  fs.writeFileSync(path.join(dir, 'media/unused.webp'), 'not in the film');
  assert.equal(changed(before, keys()), 0);
  fs.copyFileSync(path.join(dir, 'media/coffee.webp'), path.join(dir, 'media/postcard.webp'));
  const n = changed(before, keys());
  assert.ok(n > 0 && n < before.length, `${n} of ${before.length} frames`);
});

test("a file a code element's page loads from the project, replaced under the same name, renders that element again", async () => {
  const dir = jsonProject();
  const ctx = createContext(dir);
  fs.mkdirSync(path.join(dir, 'media/lib'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media/lib/paint.js'), 'window.PAINT = "#f00"');
  fs.writeFileSync(path.join(dir, 'media/lib/other.js'), 'unused');
  const { registry } = await import('../ops/registry.ts');
  await registry.run('put_composition', { name: 'c', composition: { meta: { width: 32, height: 24, fps: 4, duration: 1 }, elements: [] } }, ctx);
  const page = '<script src="/media/lib/paint.js"></script><script>window.seek = () => (document.body.style.background = window.PAINT)</script>';
  await registry.run('add_code', { composition: 'c', html: page, w: 16, h: 12 }, ctx);
  const keys = keysOf(dir, 'c');
  const before = keys();
  fs.writeFileSync(path.join(dir, 'media/lib/other.js'), 'not loaded by the page');
  assert.equal(changed(before, keys()), 0);
  fs.writeFileSync(path.join(dir, 'media/lib/paint.js'), 'window.PAINT = "#00f" ');
  assert.equal(changed(before, keys()), before.length);
});

test("a picture a kept site's piece shows, replaced under the same name, renders the piece again", async () => {
  const dir = jsonProject();
  const ctx = createContext(dir);
  fs.mkdirSync(path.join(dir, 'sites/demo/html'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'sites/demo/img'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sites/demo/img/logo.png'), 'one');
  fs.writeFileSync(path.join(dir, 'sites/demo/img/other.png'), 'one');
  fs.writeFileSync(path.join(dir, 'sites/demo/html/hero.html'), '<div style="width:40px"><img src="/sites/demo/img/logo.png"></div>');
  const { registry } = await import('../ops/registry.ts');
  await registry.run(
    'put_composition',
    {
      name: 's',
      composition: {
        meta: { width: 64, height: 48, fps: 4, duration: 1 },
        elements: [{ id: 'hero', type: 'html', props: { x: 32, y: 24, w: 40, src: '/sites/demo/html/hero.html' } }],
      },
    },
    ctx,
  );
  const keys = keysOf(dir, 's');
  const before = keys();
  fs.writeFileSync(path.join(dir, 'sites/demo/img/other.png'), 'not shown');
  assert.equal(changed(before, keys()), 0);
  fs.writeFileSync(path.join(dir, 'sites/demo/img/logo.png'), 'another picture');
  assert.equal(changed(before, keys()), before.length);
});

test('keys kept with one compiled snapshot are checked against its file stamps', () => {
  const dir = jsonProject('sample');
  const ctx = createContext(dir);
  const c = ctx.project.compiled({ composition: 'promo' });
  const frames = Array.from({ length: c.frames }, (_, n) => n);
  const keys = () => frameKeys(c, frames, { scale: 1, quality: 90, dir });
  const before = keys();
  assert.deepEqual(keys(), before);
  fs.copyFileSync(path.join(dir, 'media/coffee.webp'), path.join(dir, 'media/postcard.webp'));
  const after = keys();
  const n = changed(before, after);
  assert.ok(n > 0 && n < before.length, `${n} of ${before.length} frames`);
  assert.deepEqual(after, keysOf(dir, 'promo')());
});

test("a component's schema default renders again; a comment in its code does not", () => {
  const dir = jsonProject('tobs');
  const keys = keysOf(dir, 'teaser-slash');
  const before = keys();
  // the search field the film shows (m3e-button is in the project's assets, not on screen)
  const cdir = path.join(dir, 'components/m3e-text-field');
  fs.appendFileSync(path.join(cdir, 'component.ts'), '\n// a note\n');
  assert.equal(changed(before, keys()), 0);
  const file = path.join(cdir, 'schema.json');
  const schema = JSON.parse(fs.readFileSync(file, 'utf8'));
  const [name, prop] = Object.entries<any>(schema.properties).find(([, p]) => typeof p.default === 'string')!;
  prop.default += ' changed';
  assert.ok(name);
  fs.writeFileSync(file, JSON.stringify(schema));
  const n = changed(before, keys());
  assert.ok(n > 0 && n < before.length, `${n} of ${before.length} frames`);
});

test('an edited nested composition renders again where it shows, and nowhere else, at any depth', () => {
  const dir = jsonProject('sample');
  const file = (name: string) => path.join(dir, 'compositions', `${name}.json`);
  // el-ch4 for the first two seconds, then el-outro, which nests el-frame-long
  const film = {
    version: 2,
    meta: { width: 1920, height: 1080, fps: 60, duration: 4 },
    elements: [
      { id: 'ch4', type: 'composition', start: 0, end: 2, props: { composition: 'el-ch4' } },
      { id: 'outro', type: 'composition', start: 2, end: 4, props: { composition: 'el-outro' } },
    ],
  };
  fs.writeFileSync(file('film'), JSON.stringify(film));
  const keys = keysOf(dir, 'film');
  const edit = (name: string) => {
    const doc = JSON.parse(fs.readFileSync(file(name), 'utf8'));
    doc.meta.background = '#123456';
    fs.writeFileSync(file(name), JSON.stringify(doc));
  };
  const before = keys();
  assert.equal(before.length, 240);
  const at = (a: string[], b: string[]) => a.flatMap((k, n) => (k !== b[n] ? [n] : []));
  edit('el-ch4');
  const direct = keys();
  assert.deepEqual(at(before, direct), [...Array(120).keys()]);
  edit('el-frame-long');
  const deep = at(direct, keys());
  assert.ok(deep.length > 0 && deep.every((n) => n >= 120), `${deep.length} frames, from ${deep[0]}`);
});

test("a composition's colour label and icon, and its sounds, render nothing again: the film's, a nested one's, an inline group's", async () => {
  const dir = jsonProject();
  const ctx = createContext(dir);
  const run = (name: string, input: Record<string, unknown>) => registry.run(name, input, ctx);
  const meta = { width: 64, height: 48, fps: 4, duration: 2 };
  await run('put_composition', { name: 'inner', composition: { meta, elements: [{ id: 'dot', type: 'shape', props: { x: 8, y: 8, w: 8, h: 8 } }] } });
  await run('put_composition', {
    name: 'film',
    composition: {
      meta,
      elements: [
        { id: 'nest', type: 'composition', props: { composition: 'inner' } },
        { id: 'box', type: 'composition', elements: [{ id: 'bar', type: 'shape', props: { x: 30, y: 20, w: 20, h: 4 } }] },
      ],
    },
  });
  const keys = () => {
    const c = ctx.project.compiled({ composition: 'film' });
    const ns = Array.from({ length: c.frames }, (_, n) => n);
    return { render: frameKeys(c, ns, { scale: 1, quality: 90, dir }), bake: ns.map(bakeFrameKeyer(c, 'light')) };
  };
  const before = keys();
  await run('set_label', { composition: 'film', label: 'red', icon: 'star' });
  await run('set_label', { composition: 'inner', label: 'teal', icon: 'zap' });
  await run('set_label', { composition: 'film', element: 'box', label: 'amber', icon: 'gift' });
  assert.deepEqual(keys(), before);
  // a sound is heard, not drawn: under the film, or under the composition it shows
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media', 'beat.mp3'), 'not really a sound');
  await run('add_sound', { composition: 'inner', src: '/media/beat.mp3', at: 0.5 });
  await run('add_sound', { composition: 'film', src: '/media/beat.mp3' });
  assert.deepEqual(keys(), before);
});

test('a nested composition counts only on the frames it can be seen on (its keyframed opacity above 0)', () => {
  const dir = jsonProject('sample');
  const keys = keysOf(dir, 'moga-promo');
  const before = keys();
  // el-ch4 stands in the film's depth space all film long, unseen (opacity 0) until its stretch
  const file = path.join(dir, 'compositions', 'el-ch4.json');
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  doc.meta.background = '#123456';
  fs.writeFileSync(file, JSON.stringify(doc));
  const n = changed(before, keys());
  assert.ok(n > 0 && n < before.length / 2, `${n} of ${before.length} frames`);
});

test('a one-frame curve with identical endpoints changes only the shutter sample between them, in any seek order', () => {
  const film = (ease: string, motionBlur: boolean): Doc => ({
    version: 2,
    meta: { width: 64, height: 48, fps: 30, duration: 3 },
    elements: [
      { id: 'back', type: 'shape', props: { x: 18, y: 16, w: 8, h: 8 } },
      {
        id: 'front',
        type: 'shape',
        motionBlur,
        props: { x: 20, w: 8, h: 8 },
        anim: [{ prop: 'x', at: '44f', from: 20, to: 40, ease, dur: 1 / 30 }],
      },
    ],
  });
  const order = Array.from({ length: 90 }, (_, i) => (i * 43) % 90);
  const keys = (ease: string, motionBlur: boolean) => {
    const c = compile(film(ease, motionBlur), {});
    return [order.map(bakeFrameKeyer(c, 'light')), frameKeys(c, order, { scale: 1, quality: 90 })];
  };
  for (const blur of [false, true]) {
    const before = keys('linear', blur);
    keys('inQuad', blur).forEach((after, i) =>
      assert.deepEqual(
        order.filter((_, n) => before[i]![n] !== after[n]),
        blur ? [45] : [],
      ),
    );
  }
});

test('an element that moves only along its path of stops keys each frame by where it is', () => {
  // Two paths from the same first stop: it rests there, then glides to the second (core/pointer-path.ts), so the
  // frames before it leaves are the same and those after differ (render-graph row 8).
  const film = (to: { x: number; y: number }): Doc => ({
    version: 2,
    meta: { width: 96, height: 64, fps: 4, duration: 3 },
    elements: [
      {
        id: 'box',
        type: 'shape',
        path: [
          { at: 0, x: 10, y: 10 },
          { at: 2, ...to },
        ],
        props: { x: 32, y: 32, w: 20, h: 12 },
      },
    ],
  });
  const keys = (to: { x: number; y: number }) => {
    const c = compile(film(to), {});
    const ns = Array.from({ length: c.frames }, (_, n) => n);
    return [ns.map(bakeFrameKeyer(c, 'light')), frameKeys(c, ns, { scale: 1, quality: 90 })];
  };
  const a = keys({ x: 50, y: 30 });
  const b = keys({ x: 80, y: 50 });
  const stops = (to: { x: number; y: number }) => [
    { at: 0, x: 10, y: 10 },
    { at: 2, ...to },
  ];
  const moved = a[0]!.map((_, n) => JSON.stringify(pathAt(stops({ x: 50, y: 30 }), n / 4)) !== JSON.stringify(pathAt(stops({ x: 80, y: 50 }), n / 4)));
  assert.ok(moved.filter(Boolean).length >= 4 && !moved[0]);
  for (const i of [0, 1])
    assert.deepEqual(
      a[i]!.map((k, n) => k !== b[i]![n]),
      moved,
    );
});

test('a video named by its path elsewhere on disk renders again when it is linked or let go: only a linked one is drawn', async () => {
  const dir = jsonProject();
  const outside = fs.mkdtempSync(path.join(path.dirname(dir), 'moga-linked-'));
  const video = path.join(outside, 'take.mp4');
  fs.writeFileSync(video, 'video bytes');
  const ctx = createContext(dir);
  const meta = { width: 64, height: 48, fps: 4, duration: 1 };
  await registry.run(
    'put_composition',
    { name: 'cut', composition: { version: 2, meta, elements: [{ id: 'v', type: 'video', props: { src: video, x: 32, y: 24, w: 64, h: 48 } }] } },
    ctx,
  );
  const references = (list: string[]) => {
    const f = path.join(dir, 'moga.json');
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), references: list }));
  };
  const keys = () => {
    const c = ctx.project.compiled({ composition: 'cut' });
    const ns = Array.from({ length: c.frames }, (_, n) => n);
    return { render: frameKeys(c, ns, { scale: 1, quality: 90, dir }), bake: ns.map(bakeFrameKeyer(c, 'light')) };
  };
  const unlinked = keys();
  references([video]);
  const linked = keys();
  assert.equal(changed(unlinked.render, linked.render), unlinked.render.length, 'linked, it is drawn: every frame renders again');
  assert.equal(changed(unlinked.bake, linked.bake), unlinked.bake.length);
  references([]);
  assert.deepEqual(keys(), unlinked, 'let go, it is not drawn, as before it was linked');
  fs.rmSync(outside, { recursive: true, force: true });
});
