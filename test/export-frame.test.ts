// One frame of a composition written as a picture (export_frame, ops/registry/export-frame.ts): a one-frame composition
// at 29.97 and 23.976 fps, PNG with its background or transparent, JPEG and WebP, half size, and what it refuses.
// TSX compositions need moga-gpu built (cd engine && cargo build --release --bin moga-gpu, or MOGA_GPU); durations
// in frames are checked without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { durationSeconds, framesSeconds, rateOf } from '../core/rate.ts';
import { engineStills } from '../ops/engine-draw.ts';
import { engineBinary } from '../ops/engine-render.ts';

const real = engineBinary();
const skip = !fs.existsSync(real) && 'moga-gpu is not built';

const cover = `export default (
  <Composition id="cover" width={320} height={180} fps={29.97} duration={0.033366} background="#102030">
    <Rect id="box" x={60} y={35} w={100} h={50} fill="#ff0000" />
  </Composition>
);
`;

function project(source = cover) {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'cover.tsx'), source);
  return { dir, ctx: createContext(dir) };
}
const pixel = (p: PNG, x: number, y: number) => [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4)];

test('a duration in frames is that many frames, whatever the rate', () => {
  assert.equal(framesSeconds(1, 29.97), 0.033366);
  assert.equal(framesSeconds(1, 23.976), 0.041708);
  assert.equal(framesSeconds(1, 25), 0.04);
  for (const fps of [23.976, 24, 25, 29.97, 30, 50, 59.94, 60])
    for (const n of [1, 2, 100, 1799]) {
      const s = framesSeconds(n, fps);
      const { num, den } = rateOf(fps);
      const end = (n * den) / num;
      // never past the n-th frame's end (that would be another frame), never back into frame n - 1
      assert.ok(s <= end && s > end - 1e-5, `${n} frames at ${fps}: ${s} against ${end}`);
    }
  assert.equal(durationSeconds('1f', 29.97), 0.033366);
  assert.equal(durationSeconds(' 2.5 ', 30), 2.5);
  assert.equal(durationSeconds('3s', 30), 3);
  assert.equal(durationSeconds(4, 30), 4);
  assert.throws(() => durationSeconds('0f', 30), /at least one frame/);
  assert.throws(() => durationSeconds('2b', 30), /bad duration/);
});

test('a TSX one-frame composition at 29.97 or 23.976 fps is made and exported as one frame', { skip }, async () => {
  const { dir, ctx } = project();
  for (const [name, fps] of [
    ['ntsc', 29.97],
    ['film', 23.976],
  ] as const) {
    const made = (await registry.run('new_composition', { name, tsx: true, width: 320, height: 180, fps, duration: '1f', background: '#102030' }, ctx)) as {
      meta: { duration: number };
    };
    assert.equal(made.meta.duration, framesSeconds(1, fps));
    const r = (await registry.run('export_frame', { composition: name, t: '1f' }, ctx)) as { frame: number; out: string };
    // it has frame 0 only: a later time is its last frame
    assert.equal(r.frame, 0, `${name}: one frame`);
    assert.ok(fs.existsSync(path.join(dir, r.out)));
  }
  // set_format takes a duration in frames too, counted at the new rate
  const changed = (await registry.run('set_format', { composition: 'ntsc', fps: 59.94, duration: '2f' }, ctx)) as { meta: { duration: number } };
  assert.equal(changed.meta.duration, framesSeconds(2, 59.94));
});

test('a frame is a PNG with its background, or transparent where it leaves it out', { skip }, async () => {
  const { dir, ctx } = project();
  const solid = (await registry.run('export_frame', { composition: 'cover' }, ctx)) as { out: string; alpha: boolean; width: number };
  assert.equal(solid.out, 'out/frames/cover-f0.png');
  assert.equal(solid.alpha, false);
  const a = PNG.sync.read(fs.readFileSync(path.join(dir, solid.out)));
  assert.deepEqual([a.width, a.height], [320, 180]);
  assert.deepEqual(pixel(a, 300, 170), [16, 32, 48, 255], 'the background');
  assert.deepEqual(pixel(a, 100, 50), [255, 0, 0, 255], 'the box');

  const out = path.join(dir, 'covers', 'clear.png');
  const clear = (await registry.run('export_frame', { composition: 'cover', transparent: true, out, absolute_out: true }, ctx)) as {
    out: string;
    alpha: boolean;
  };
  assert.equal(clear.out, out);
  assert.equal(clear.alpha, true);
  const b = PNG.sync.read(fs.readFileSync(out));
  assert.equal(pixel(b, 300, 170)[3], 0, 'no background');
  assert.deepEqual(pixel(b, 100, 50), [255, 0, 0, 255], 'the box stays');
  assert.deepEqual(
    fs.readdirSync(path.dirname(out)).filter((f) => f.includes('partial')),
    [],
    'no partial file left',
  );
});

test('a frame is a JPEG over black, or a WebP that keeps its alpha, at half size', { skip }, async () => {
  const { dir, ctx } = project();
  const jpeg = (await registry.run('export_frame', { composition: 'cover', format: 'jpeg', quality: 90 }, ctx)) as { out: string; bytes: number };
  const j = fs.readFileSync(path.join(dir, jpeg.out));
  assert.equal(jpeg.out, 'out/frames/cover-f0.jpg');
  assert.deepEqual([...j.subarray(0, 3)], [0xff, 0xd8, 0xff], 'a JPEG');
  assert.equal(j.length, jpeg.bytes);

  const webp = (await registry.run('export_frame', { composition: 'cover', format: 'webp', transparent: true, scale: 0.5 }, ctx)) as {
    out: string;
    width: number;
    height: number;
    alpha: boolean;
  };
  const w = fs.readFileSync(path.join(dir, webp.out));
  assert.equal(w.subarray(0, 4).toString(), 'RIFF');
  assert.equal(w.subarray(8, 12).toString(), 'WEBP');
  assert.deepEqual([webp.width, webp.height, webp.alpha], [160, 90, true]);
});

test('the command line leaves the background out for a composition it draws itself', { skip }, async () => {
  const { dir } = project();
  const out = fs.mkdtempSync(path.join(dir, 'cli-'));
  const [s] = await engineStills(dir, 'compositions/cover.tsx', [0], { outDir: out, transparent: true });
  const p = PNG.sync.read(fs.readFileSync(s!.file));
  assert.equal(pixel(p, 300, 170)[3], 0);
  assert.equal(pixel(p, 100, 50)[3], 255);
});

test('export_frame refuses what a picture cannot hold', async () => {
  const { ctx } = project();
  await assert.rejects(registry.run('export_frame', { composition: 'cover', format: 'jpeg', transparent: true }, ctx), /JPEG keeps no transparency/);
  await assert.rejects(registry.run('export_frame', { composition: 'cover', format: 'webp', out: 'covers/a.png' }, ctx), /\.webp file/);
  await assert.rejects(registry.run('export_frame', { composition: 'cover', lang: 'fr' }, ctx), /no translations for "fr"/);
});

test('a keyed Blur on text softens the exported glyphs and undo restores the original layer', { skip }, async () => {
  const source = `export default (<Composition id="cover" width={480} height={270} fps={30} duration={2}>
    <Text id="title" x={240} y={135} rotate={8} scale={1.1} size={64} color="#ffffff" text="Sunrise" />
  </Composition>);`;
  const { dir, ctx } = project(source);
  const file = 'compositions/cover.tsx';
  const frame = async (t: number) => {
    const out = 'out/title.png';
    await registry.run('export_frame', { composition: 'cover', t, transparent: true, out }, ctx);
    return PNG.sync.read(fs.readFileSync(path.join(dir, out))).data;
  };
  try {
    const sharp = await frame(0);
    await registry.run(
      'write_tsx_nodes',
      {
        path: file,
        layer: 'title',
        edit: { edit: 'add', node: { id: 'soft', tag: 'Blur', attrs: { radius: '{[{at:0,value:0},{at:1,value:10}]}' } } },
      },
      ctx,
    );
    assert.deepEqual(await frame(0), sharp, 'the layer keeps its transform and text at zero radius');
    const blurred = await frame(1);
    const translucent = (pixels: Buffer) => pixels.filter((a, i) => i % 4 === 3 && a > 0 && a < 255).length;
    assert.ok(translucent(blurred) > translucent(sharp), 'blur spreads the glyph edges');
    await registry.run('undo', {}, ctx);
    assert.equal(fs.readFileSync(path.join(dir, file), 'utf8'), source);
    assert.deepEqual(await frame(1), sharp);
  } finally {
    await ctx.renderer.close();
  }
});

test(
  "a read-only copy of a 2.0 project draws on the engine's own route what its owner's moved project draws, and its files stay as they are",
  { skip },
  async () => {
    // a text the move to 3.0 changes: two lines standing right-aligned on their middle in 2.0, and a component of the
    // project's own with a one-line left alignment that did nothing in 2.0
    const film = `import Tag from '../components/tag.tsx';
export default (
  <Composition id="film" width={320} height={180} fps={30} duration={1} background="#102030">
    <Text id="two" text={"Two\\nlines here"} x={160} y={60} size={24} color="#ffffff" align="right" />
    <Tag id="tag" />
  </Composition>
);
`;
    const tag = `export default function Tag() {
  return <Text id="t" text="Left" x={160} y={140} size={24} color="#ffcc00" align="left" />;
}
`;
    const made = (more: Record<string, unknown>) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-format-'));
      fs.mkdirSync(path.join(dir, 'compositions'));
      fs.mkdirSync(path.join(dir, 'components'));
      fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
      fs.writeFileSync(path.join(dir, 'components', 'tag.tsx'), tag);
      fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'two', format: '2.0', ...more }));
      return dir;
    };
    const opened = made({});
    await registry.run('convert_project', {}, createContext(opened));
    const view = made({
      view: { hub: 'https://hub.invalid', token: 't', project: 'p', name: 'v', include: [], allow_copy: false, allow_download: false, size: 0, opened: '' },
    });
    const files = (dir: string) =>
      ['moga.json', 'compositions/film.tsx', 'components/tag.tsx'].map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).concat(fs.readdirSync(dir).sort());
    const before = files(view);
    const draw = async (dir: string) => {
      const [s] = await engineStills(dir, 'compositions/film.tsx', [0], { outDir: path.join(dir, 'out') });
      return PNG.sync.read(fs.readFileSync(s!.file)).data;
    };
    const [want, got] = [await draw(opened), await draw(view)];
    assert.ok(want.equals(got), 'the copy draws other pixels than its moved project');
    fs.rmSync(path.join(view, 'out'), { recursive: true });
    assert.deepEqual(files(view), before);
  },
);

test('a picture’s effect is exported where the picture is, and softens it once it has a radius', { skip }, async () => {
  const source = `export default (<Composition id="cover" width={480} height={270} fps={30} duration={2}>
    <Image id="photo" src="/media/photo.png" x={240} y={135} w={200} h={100} rotate={8} opacity={0.8} />
  </Composition>);`;
  const { dir, ctx } = project(source);
  const photo = new PNG({ width: 8, height: 4 });
  photo.data.fill(255);
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media/photo.png'), PNG.sync.write(photo));
  const frame = async (t: number) => {
    const out = 'out/photo.png';
    await registry.run('export_frame', { composition: 'cover', t, transparent: true, out }, ctx);
    return PNG.sync.read(fs.readFileSync(path.join(dir, out))).data;
  };
  const edges = (pixels: Buffer) => pixels.filter((a, i) => i % 4 === 3 && a > 0 && a < 150).length;
  try {
    const bare = await frame(0);
    assert.ok(
      bare.some((a, i) => i % 4 === 3 && a > 0),
      'the picture is drawn',
    );
    const node = { id: 'soft', tag: 'Blur', attrs: { radius: '{[{at:0,value:0},{at:1,value:10}]}' } };
    await registry.run('write_tsx_nodes', { path: 'compositions/cover.tsx', layer: 'photo', edit: { edit: 'add', node } }, ctx);
    const none = await frame(0);
    assert.ok(
      bare.every((v, i) => i % 4 !== 3 || Math.abs(v - none[i]!) <= 2),
      'at no radius it is the picture as it was',
    );
    assert.ok(edges(await frame(1)) > edges(bare) * 2, 'the blur spreads its edges');
  } finally {
    await ctx.renderer.close();
  }
});
