// A composition's ground: a new composition is transparent, one from before TSX with no
// background still paints the surface, an MP4 shows black where nothing is painted, and a WebM keeps the transparency.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { convertProject } from '../ops/registry/convert-project.ts';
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
/** Puts a red box in the middle of an empty composition. */
const box = (name: string) => {
  const file = path.join(ctx.project.dir, 'compositions', `${name}.tsx`);
  const tsx = fs.readFileSync(file, 'utf8');
  const inside = '<Rect id="box" x={960} y={540} w={400} h={300} fill="#ff0000" />';
  fs.writeFileSync(file, tsx.replace(' />\n);', `>\n    ${inside}\n  </Composition>\n);`));
};

/** A project from before TSX with one composition that names no background, converted. */
const converted = async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-test-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'Old' }));
  const red = { id: 'box', type: 'shape', props: { x: 960, y: 540, w: 400, h: 300, fill: '#ff0000' } };
  const old = { version: 2, meta: { width: 1920, height: 1080, fps: 30, duration: 2, theme: 'light' }, elements: [red] };
  fs.writeFileSync(path.join(dir, 'compositions', 'old.json'), JSON.stringify(old));
  const c = createContext(dir);
  after(() => c.renderer.close());
  await convertProject({ project: c.project }, {});
  return c;
};

test('a new composition is transparent; one from before TSX that names no background still paints the surface', async () => {
  await run('new_composition', { name: 'clear', duration: 2 });
  box('clear');

  // a still keeps what is transparent: the corner is see-through, the box solid
  const [clear] = await run('still', { composition: 'clear', t: [1] });
  const c = png(clear.file);
  assert.equal(at(c, 20, 20)[3], 0, 'nothing is painted in the corner');
  assert.deepEqual(at(c, 960, 540), [255, 0, 0, 255]);

  // the old composition paints the surface, as it always did
  const old = await converted();
  const [frame] = (await registry.run('still', { composition: 'old', t: [1] }, old)) as { file: string }[];
  const o = png(path.resolve(old.project.dir, frame!.file));
  const [r, g, b, a] = at(o, 20, 20);
  assert.ok(Math.min(r!, g!, b!) > 230, `the light surface, not ${at(o, 20, 20)}`);
  assert.equal(a, 255);
  assert.deepEqual(at(o, 960, 540), [255, 0, 0, 255]);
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
});
