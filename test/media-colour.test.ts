// What a file was recorded in (interpret_media): kept with its id in library/media.json, listed and found with the
// file, carried by a package, and told to a web engine only when it changes (runtime/engine-colours.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { colourAt, colourTable, mediaTable } from '../ops/media-ids.ts';
import { checkMediaInfo } from '../ops/media-meta.ts';
import { stillOf } from '../ops/media-read.ts';
import { PNG } from 'pngjs';
import { colourChanges } from '../runtime/engine-colours.ts';
import { tmpProject } from './helpers.ts';

const run = (ctx: ReturnType<typeof createContext>, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);

function project() {
  const ctx = createContext(tmpProject());
  fs.mkdirSync(path.join(ctx.project.dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'media', 'a7s-beach.mov'), 'not really a film');
  fs.writeFileSync(path.join(ctx.project.dir, 'media', 'voice.wav'), 'not really a sound');
  return ctx;
}

test('interpret_media keeps a file’s colour with its id, and null takes it away', async () => {
  const ctx = project();
  const dir = ctx.project.dir;
  const r = await run(ctx, 'interpret_media', { media: 'media/a7s-beach.mov', colour: 'slog3-sgamut3cine' });
  assert.equal(r.path, 'media/a7s-beach.mov');
  assert.equal(r.colour, 'slog3-sgamut3cine');
  assert.match(r.name, /^Sony /);
  assert.match(r.media, /^media:/);
  assert.equal(colourAt(dir, 'media/a7s-beach.mov'), 'slog3-sgamut3cine');
  assert.equal(colourAt(dir, '/media/a7s-beach.mov'), 'slog3-sgamut3cine');
  assert.deepEqual(colourTable(dir), { 'media/a7s-beach.mov': 'slog3-sgamut3cine' });
  // the same file by its id
  assert.equal((await run(ctx, 'interpret_media', { media: r.media, colour: null })).colour, null);
  assert.equal(colourAt(dir, 'media/a7s-beach.mov'), undefined);
  assert.ok(!('colour' in Object.values(mediaTable(dir))[0]!));
});

test('interpret_media takes only videos and pictures, and only interpretations it knows', async () => {
  const ctx = project();
  await assert.rejects(run(ctx, 'interpret_media', { media: 'media/voice.wav', colour: 'slog3-sgamut3cine' }), /not a video or a picture/);
  await assert.rejects(run(ctx, 'interpret_media', { media: 'media/a7s-beach.mov', colour: 'slog9' }));
  await assert.rejects(run(ctx, 'interpret_media', { media: 'media/missing.mov', colour: 'slog3-sgamut3cine' }), /not a file of this project/);
});

test('a media file’s info carries its colour, and only a known one', () => {
  assert.equal(checkMediaInfo('beach.mov', { type: 'video', colour: 'slog3-sgamut3cine' }).colour, 'slog3-sgamut3cine');
  assert.throws(() => checkMediaInfo('beach.mov', { type: 'video', colour: 'slog9' }), /colour is a colour interpretation/);
  assert.throws(() => checkMediaInfo('voice.wav', { type: 'audio', colour: 'slog3-sgamut3cine' }), /colour is a colour interpretation/);
});

test('an engine hears each change once, and null for a file the project no longer names', () => {
  const engine = {};
  assert.deepEqual(colourChanges(engine, { 'media/a.mov': 'slog3-sgamut3cine' }), [{ op: 'interpret', src: 'media/a.mov', colour: 'slog3-sgamut3cine' }]);
  assert.deepEqual(colourChanges(engine, { 'media/a.mov': 'slog3-sgamut3cine' }), []);
  assert.deepEqual(colourChanges(engine, { 'media/a.mov': 'vlog-vgamut', 'media/b.mov': 'clog3-cgamut' }), [
    { op: 'interpret', src: 'media/a.mov', colour: 'vlog-vgamut' },
    { op: 'interpret', src: 'media/b.mov', colour: 'clog3-cgamut' },
  ]);
  assert.deepEqual(colourChanges(engine, { 'media/b.mov': 'clog3-cgamut' }), [{ op: 'interpret', src: 'media/a.mov', colour: null }]);
  // another engine has heard nothing yet
  assert.equal(colourChanges({}, { 'media/b.mov': 'clog3-cgamut' }).length, 1);
});

test('a picture recorded in Log is listed with its colour and found by its camera', async () => {
  // a real picture: search probes the project's videos and pictures
  const ctx = createContext(tmpProject());
  fs.mkdirSync(path.join(ctx.project.dir, 'media'), { recursive: true });
  fs.copyFileSync(path.join(import.meta.dirname, '..', '.agents', 'docs', 'guide', 'images', 'design.jpg'), path.join(ctx.project.dir, 'media', 'still.jpg'));
  await run(ctx, 'interpret_media', { media: 'media/still.jpg', colour: 'slog3-sgamut3cine' });
  const listed = (await run(ctx, 'list_media')) as { path: string; colour?: string }[];
  assert.equal(listed.find((m) => m.path === 'media/still.jpg')?.colour, 'slog3-sgamut3cine');
  const found = (await run(ctx, 'search', { query: 'sony', kind: 'media' })) as { title: string; detail: string }[];
  assert.deepEqual(
    found.map((h) => h.title),
    ['still.jpg'],
  );
  assert.match(found[0]!.detail, /Sony S-Log3/);
});

/** The engine's look for an interpretation (core/colour-luts) at R′G′B′ code values, interpolated as ffmpeg's lut3d
 * interpolates (tetrahedral), in 8 bits. */
function looked(colour: string, rgb: [number, number, number]): number[] {
  const text = fs.readFileSync(path.join(import.meta.dirname, '..', 'core', 'colour-luts', `${colour}.cube`), 'utf8');
  const n = Number(/LUT_3D_SIZE (\d+)/.exec(text)![1]);
  const rows = text
    .split(/\r?\n/)
    .filter((l) => /^[-\d.]+ [-\d.]+ [-\d.]+$/.test(l))
    .map((l) => l.split(' ').map(Number));
  const at = (r: number, g: number, b: number) => rows[r + n * (g + n * b)]!;
  const p = rgb.map((v) => Math.min(Math.max(v, 0), 1) * (n - 1));
  const i = p.map((v) => Math.min(Math.floor(v), n - 2));
  const [fr, fg, fb] = p.map((v, k) => v - i[k]!) as [number, number, number];
  const c = (dr: number, dg: number, db: number) => at(i[0]! + dr, i[1]! + dg, i[2]! + db);
  const mix = (w: [number, number[]][]) => [0, 1, 2].map((k) => w.reduce((s, [f, v]) => s + f * v[k]!, 0));
  const c000 = c(0, 0, 0),
    c111 = c(1, 1, 1);
  let out: number[];
  if (fr > fg) {
    if (fg > fb)
      out = mix([
        [1 - fr, c000],
        [fr - fg, c(1, 0, 0)],
        [fg - fb, c(1, 1, 0)],
        [fb, c111],
      ]);
    else if (fr > fb)
      out = mix([
        [1 - fr, c000],
        [fr - fb, c(1, 0, 0)],
        [fb - fg, c(1, 0, 1)],
        [fg, c111],
      ]);
    else
      out = mix([
        [1 - fb, c000],
        [fb - fr, c(0, 0, 1)],
        [fr - fg, c(1, 0, 1)],
        [fg, c111],
      ]);
  } else if (fb > fg)
    out = mix([
      [1 - fb, c000],
      [fb - fg, c(0, 0, 1)],
      [fg - fr, c(0, 1, 1)],
      [fr, c111],
    ]);
  else if (fb > fr)
    out = mix([
      [1 - fg, c000],
      [fg - fb, c(0, 1, 0)],
      [fb - fr, c(0, 1, 1)],
      [fr, c111],
    ]);
  else
    out = mix([
      [1 - fg, c000],
      [fg - fr, c(0, 1, 0)],
      [fr - fb, c(1, 1, 0)],
      [fb, c111],
    ]);
  return out.map((v) => Math.max(0, Math.min(255, Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)))));
}

/** R′G′B′ as the engine reads a Log clip's BT.709 Y′CbCr codes (Planes::codes): Y′ over 1023 whatever the range,
 * chroma's span widened by as much as Y′'s. */
function codesOf(y: number, cb: number, cr: number, fullRange: boolean): [number, number, number] {
  const [kr, kb] = [0.2126, 0.0722];
  const span = fullRange ? 1023 : (1023 * 224) / 219;
  const Y = y / 1023,
    Cb = (cb - 512) / span,
    Cr = (cr - 512) / span;
  const R = Y + 2 * (1 - kr) * Cr,
    B = Y + 2 * (1 - kb) * Cb;
  return [R, (Y - kr * R - kb * B) / (1 - kr - kb), B];
}

/** A 10-bit 4:2:0 clip of three patches, each Y′CbCr codes as given, made from raw planes so nothing is converted. */
function logClip(dir: string, patches: [number, number, number][], fullRange: boolean): string {
  const w = 16 * patches.length,
    h = 16;
  const plane = (pw: number, ph: number, k: number, s: number) => {
    const b = Buffer.alloc(pw * ph * 2);
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) b.writeUInt16LE(patches[Math.floor(x / s)]![k]!, (y * pw + x) * 2);
    return b;
  };
  const raw = path.join(dir, 'raw.yuv');
  fs.writeFileSync(raw, Buffer.concat([plane(w, h, 0, 16), plane(w / 2, h / 2, 1, 8), plane(w / 2, h / 2, 2, 8)]));
  const out = path.join(dir, 'media', fullRange ? 'log-full.mov' : 'log.mov');
  const range = fullRange ? 'pc' : 'tv';
  const input = ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'yuv420p10le', '-s', `${w}x${h}`, '-color_range', range, '-i', raw];
  const r = spawnSync('ffmpeg', [
    ...input,
    '-c:v',
    'libx265',
    '-x265-params',
    'lossless=1:log-level=none',
    '-pix_fmt',
    'yuv420p10le',
    '-color_range',
    range,
    out,
  ]);
  assert.equal(r.status, 0, r.stderr?.toString());
  return out;
}

test('a still of footage in camera Log is drawn as the engine draws it, its codes over white kept', async () => {
  const ctx = project();
  // grey, a code over white that a limited range's expansion would cut off, and a colour
  const patches: [number, number, number][] = [
    [420, 512, 512],
    [1000, 512, 512],
    [500, 440, 600],
  ];
  for (const fullRange of [false, true]) {
    const file = logClip(ctx.project.dir, patches, fullRange);
    const png = PNG.sync.read(Buffer.from(await stillOf({ file }, { format: 'png', colour: 'slog3-sgamut3cine' })));
    patches.forEach(([y, cb, cr], k) => {
      const o = (8 * png.width + 16 * k + 8) * 4;
      const got = [...png.data.subarray(o, o + 3)];
      const want = looked('slog3-sgamut3cine', codesOf(y, cb, cr, fullRange));
      assert.ok(
        got.every((v, c) => Math.abs(v - want[c]!) <= 2),
        `${fullRange ? 'full' : 'limited'} range, codes ${[y, cb, cr]}: ${got} for ${want}`,
      );
    });
  }
});
