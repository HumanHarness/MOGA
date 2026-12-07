// A composition's ground (core/ground.ts): a new composition is transparent, an old one with no background still
// paints the surface, an MP4 shows black where nothing is painted, and a WebM keeps the transparency.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { resolve } from '../core/core.ts';
import { tmpProject } from './helpers.ts';

const { PNG } = await import('pngjs');
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());

type Pic = { data: Buffer; width: number; height: number };
const at = (p: Pic, x: number, y: number) => [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4)];
const png = (file: string): Pic => PNG.sync.read(fs.readFileSync(path.resolve(ctx.project.dir, file)));
/** The frame at t of a video, as a PNG (RGBA). */
const frameOf = (file: string, t: number, codec: string[] = []): Pic => {
  const out = path.join(ctx.project.dir, 'out', `${path.basename(file)}-${t}.png`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...codec, '-ss', String(t), '-i', path.join(ctx.project.dir, file), '-frames:v', '1', '-pix_fmt', 'rgba', out]);
  return png(out);
};
const box = { id: 'box', type: 'shape', start: 0, end: 2, props: { x: 960, y: 540, w: 400, h: 300, fill: '#ff0000' } };
const hex = (rgb: number[]) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');

test('a new composition is transparent; one that names no background still paints the surface', async () => {
  const made = await run('new_composition', { name: 'clear', duration: 2 });
  assert.equal(made.meta.background, 'transparent');
  await run('patch_composition', { name: 'clear', patch: [{ op: 'add', path: '/elements/-', value: box }] });
  await run('put_composition', {
    name: 'old',
    composition: { version: 2, meta: { width: 1920, height: 1080, fps: 30, duration: 2, theme: 'light' }, elements: [box] },
  });

  // a still keeps what is transparent: the corner is see-through, the box solid
  const [clear] = await run('still', { composition: 'clear', t: [1] });
  const c = png(clear.file);
  assert.equal(at(c, 20, 20)[3], 0, 'nothing is painted in the corner');
  assert.deepEqual(at(c, 960, 540), [255, 0, 0, 255]);

  // the old composition paints the surface, as it always did
  const [old] = await run('still', { composition: 'old', t: [1] });
  const surface = resolve('{md.sys.color.surface}', ctx.project.compiled({ composition: 'old' }).tokens, 'light');
  assert.equal(hex(at(png(old.file), 20, 20).slice(0, 3)), surface);
  assert.equal(at(png(old.file), 20, 20)[3], 255);
});

test('an MP4 shows black where the composition is transparent; a WebM keeps the transparency on its own', async () => {
  // the few frames around 1 s that are looked at, not the whole 2 s three times over: on a busy machine three full
  // renders took more than 90 s (#628)
  const part = { quality: 'draft', from: 0.9, to: 1.1 };
  const mp4 = await run('render', { composition: 'clear', ...part });
  const m = frameOf(mp4.out, 0.1);
  assert.ok(
    at(m, 20, 20)
      .slice(0, 3)
      .every((v) => v < 12),
    `black in the corner, not ${at(m, 20, 20)}`,
  );
  const red = at(m, 960, 540);
  assert.ok(red[0] > 200 && red[1] < 60, `the box is still red: ${red}`);

  // no transparent flag: the composition's own ground is what is left out
  const webm = await run('render', { composition: 'clear', ...part, encode: { codec: 'vp9' } });
  assert.match(webm.out, /\.webm$/);
  const w = frameOf(webm.out, 0.1, ['-c:v', 'libvpx-vp9']);
  assert.equal(at(w, 20, 20)[3], 0, 'the corner stays see-through');
  assert.equal(at(w, 960, 540)[3], 255);

  // an old composition renders as before: its surface, no alpha
  const old = frameOf((await run('render', { composition: 'old', ...part })).out, 0.1);
  assert.ok(
    at(old, 20, 20)
      .slice(0, 3)
      .every((v) => v > 200),
    `the light surface, not ${at(old, 20, 20)}`,
  );
});

test('contrast over a transparent ground is not judged: the backdrop is not known until it is nested or exported', async () => {
  const text = { id: 'line', type: 'text', start: 0, end: 2, props: { text: 'Hello', x: 960, y: 300, fontSize: 96, color: '#f0f0f0' } };
  await run('patch_composition', { name: 'clear', patch: [{ op: 'add', path: '/elements/-', value: text }] });
  const contrast = async () => (await run('lint', { composition: 'clear' })).issues.filter((x: any) => x.rule === 'a11y/contrast' && x.element === 'line');
  // nothing opaque under it all the way up: no error and no review, whatever an export lays it over
  assert.deepEqual(await contrast(), []);
  // something opaque under it in its own composition is judged as before
  const plate = { id: 'plate', type: 'shape', start: 0, end: 2, props: { x: 960, y: 300, w: 600, h: 160, fill: '#ffffff' } };
  await run('patch_composition', { name: 'clear', patch: [{ op: 'add', path: '/elements/0', value: plate }] });
  assert.match((await contrast())[0]?.message ?? '', /on #ffffff/);
  // and so is a ground of its own
  await run('patch_composition', {
    name: 'clear',
    patch: [
      { op: 'remove', path: '/elements/plate' },
      { op: 'replace', path: '/meta/background', value: '#ffffff' },
    ],
  });
  assert.match((await contrast())[0]?.message ?? '', /on #ffffff/);
});

test("a composition element's text is judged against what the composition holding it draws under it", async () => {
  // a transparent card composition with light text and nothing under it at its own level
  await run('put_composition', {
    name: 'label',
    composition: {
      version: 2,
      meta: { width: 800, height: 400, fps: 30, duration: 2, theme: 'light', background: 'transparent' },
      elements: [{ id: 'word', type: 'text', start: 0, end: 2, props: { text: 'Hello', x: 400, y: 200, fontSize: 96, color: '#f0f0f0' } }],
    },
  });
  const host = (background: string, under: object[] = []) =>
    run('put_composition', {
      name: 'host',
      composition: {
        version: 2,
        meta: { width: 1920, height: 1080, fps: 30, duration: 2, theme: 'light', background },
        elements: [...under, { id: 'card', type: 'composition', start: 0, end: 2, props: { composition: 'label', x: 960, y: 540, w: 800, h: 400 } }],
      },
    });
  const contrast = async () =>
    (await run('lint', { composition: 'host' })).issues.filter(
      (x: any) => x.rule === 'a11y/contrast' && x.element === 'card' && /"word" inside it/.test(x.message),
    );

  // over the parent's white ground: unreadable
  await host('#ffffff');
  assert.match((await contrast())[0]?.message ?? '', /on #ffffff/);
  // over its dark ground: fine
  await host('#101010');
  assert.deepEqual(await contrast(), []);
  // a transparent parent with a white plate under the card: judged against the plate
  await host('transparent', [{ id: 'plate', type: 'shape', start: 0, end: 2, props: { x: 960, y: 540, w: 1000, h: 600, fill: '#ffffff' } }]);
  assert.match((await contrast())[0]?.message ?? '', /on #ffffff/);
  // nothing opaque all the way up: not judged
  await host('transparent');
  assert.deepEqual(await contrast(), []);
  // the card's own ground comes first: dark under the light text, over a white parent, is fine
  await run('patch_composition', { name: 'label', patch: [{ op: 'replace', path: '/meta/background', value: '#202020' }] });
  await host('#ffffff');
  assert.deepEqual(await contrast(), []);
});
