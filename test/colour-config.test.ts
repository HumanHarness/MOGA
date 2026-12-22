// Colour configurations through the operation registry (inspect_colour_config, convert_colour): the engine's own
// evaluation run as Wasm in Node on engine/fixture/ocio/mini-v1, against OpenColorIO 2.6.0's figures for it
// (reference.json), and the bundle's boundary as the CLI and the Studio's server meet it. The evaluation itself is
// tested in Rust (engine/format/src/ocio/tests.rs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const FIXTURE = path.resolve(import.meta.dirname, '../engine/fixture/ocio/mini-v1');
const run = (ctx: ReturnType<typeof createContext>, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);
const reference = JSON.parse(fs.readFileSync(path.join(FIXTURE, 'reference.json'), 'utf8'));

/** The fixture copied into a project's folder, to change one file of it. */
function copied(ctx: ReturnType<typeof createContext>): string {
  const to = path.join(ctx.project.dir, 'colour', 'mini');
  fs.cpSync(FIXTURE, to, { recursive: true });
  return to;
}

test('inspect_colour_config lists spaces, roles, displays and views, and which spaces MOGA can use', async () => {
  const ctx = createContext(tmpProject());
  const r = await run(ctx, 'inspect_colour_config', { config: FIXTURE });
  assert.equal(r.name, 'moga-mini-v1');
  assert.equal(r.version, '2.1');
  assert.match(r.fingerprint, /^[0-9a-f]{32}$/);
  assert.equal(r.roles.scene_linear, 'Linear Rec.709');
  assert.deepEqual(
    r.displays[0].views.map((v: { name: string }) => v.name),
    ['Film', 'Film (trilinear)', 'Raw'],
  );
  assert.deepEqual(
    r.files.map((f: { path: string }) => f.path),
    ['luts/film-curve.spi1d', 'luts/film-look.cube'],
  );
  // every space converts, the one made of OpenColorIO's built-in ACEScct transform too (#2007)
  assert.deepEqual(
    r.spaces.filter((s: { usable: boolean }) => !s.usable),
    [],
  );
  assert.equal(r.spaces.find((s: { name: string }) => s.name === 'ACEScct (built-in)').input, true);
  // the same config named by its file, or relative to the project, is the same bundle
  const dir = copied(ctx);
  const again = await run(ctx, 'inspect_colour_config', { config: 'colour/mini/config.ocio' });
  assert.equal(again.fingerprint, r.fingerprint);
  assert.equal(again.path, path.join('colour', 'mini', 'config.ocio').split(path.sep).join('/'));
  assert.ok(fs.existsSync(dir));
});

test('convert_colour lands on OpenColorIO 2.6.0, straight and premultiplied, and keeps alpha', async () => {
  const ctx = createContext(tmpProject());
  const samples: number[][] = reference.samples;
  const want: number[][] = reference.conversions.find((c: { from: string; to: string }) => c.from === 'ACEScg' && c.to === 'sRGB Display').rgb;
  const r = await run(ctx, 'convert_colour', { config: FIXTURE, from: 'ap1', to: 'sRGB Display', pixels: samples });
  assert.equal(r.from, 'ACEScg');
  assert.equal(r.identity, false);
  r.pixels.forEach((p: number[], i: number) => {
    assert.equal(p.length, 3);
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(p[k] - want[i][k]) <= 1e-6 * Math.max(1, Math.abs(want[i][k])), `${samples[i]}: ${p} against ${want[i]}`);
  });
  const half = await run(ctx, 'convert_colour', {
    config: FIXTURE,
    from: 'ACEScg',
    to: 'sRGB Display',
    alpha: 'premultiplied',
    pixels: samples.map((s) => [s[0] * 0.5, s[1] * 0.5, s[2] * 0.5, 0.5]),
  });
  half.pixels.forEach((p: number[], i: number) => {
    assert.equal(p[3], 0.5);
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(p[k] / 0.5 - want[i][k]) <= 4e-6 * Math.max(1, Math.abs(want[i][k])), `${samples[i]} premultiplied: ${p}`);
  });
  // a data space converts nothing
  const raw = await run(ctx, 'convert_colour', { config: FIXTURE, from: 'Raw', to: 'sRGB Display', pixels: [[2, -1, 0.5]] });
  assert.deepEqual([raw.identity, raw.pixels], [true, [[2, -1, 0.5]]]);
});

test('a conversion is keyed to the bytes it uses: only the LUT changes, and so do its fingerprint and pixels', async () => {
  const ctx = createContext(tmpProject());
  const dir = copied(ctx);
  const ask = () => run(ctx, 'convert_colour', { config: dir, from: 'ACEScg', to: 'sRGB Display', pixels: [[0, 0, 0]] });
  const before = await ask();
  const cube = path.join(dir, 'luts', 'film-look.cube');
  fs.writeFileSync(cube, fs.readFileSync(cube, 'utf8').replace('\n0.000000 0.000000 0.000000\n', '\n0.100000 0.000000 0.000000\n'));
  const after = await ask();
  assert.notEqual(after.fingerprint, before.fingerprint);
  assert.notEqual(after.config, before.config);
  assert.notDeepEqual(after.pixels, before.pixels);
});

test('a config may name only files in its own folder, and says which one is wrong', async () => {
  const ctx = createContext(tmpProject());
  const dir = copied(ctx);
  const config = path.join(dir, 'config.ocio');
  const text = fs.readFileSync(config, 'utf8');
  fs.rmSync(path.join(dir, 'luts', 'film-curve.spi1d'));
  await assert.rejects(run(ctx, 'inspect_colour_config', { config: dir }), (e: Error & { cause?: any }) => {
    assert.equal(e.cause?.code, 'ocio/missing-file');
    assert.equal(e.cause?.path, 'luts/film-curve.spi1d');
    return true;
  });
  fs.writeFileSync(config, text.replace('src: film-curve.spi1d', 'src: ../../secret.spi1d'));
  await assert.rejects(run(ctx, 'inspect_colour_config', { config: dir }), /leaves the config's folder/);
  fs.writeFileSync(config, text.replace('src: film-curve.spi1d', 'src: $SHOT/film-curve.spi1d'));
  await assert.rejects(run(ctx, 'inspect_colour_config', { config: dir }), /\$SHOT, which the config does not define/);
  // a link inside the folder that leads out of it
  fs.writeFileSync(config, text);
  fs.writeFileSync(path.join(ctx.project.dir, 'outside.spi1d'), fs.readFileSync(path.join(FIXTURE, 'luts', 'film-curve.spi1d')));
  let linked = true;
  try {
    fs.symlinkSync(path.join(ctx.project.dir, 'outside.spi1d'), path.join(dir, 'luts', 'film-curve.spi1d'));
  } catch {
    linked = false; // Windows without the right to make links
  }
  if (linked) await assert.rejects(run(ctx, 'inspect_colour_config', { config: dir }), /outside the config's folder/);
  await assert.rejects(
    run(ctx, 'convert_colour', { config: FIXTURE, from: 'ACEScg', to: 'Rec.2020', pixels: [[1, 1, 1]] }),
    /no colour space, alias or role "Rec.2020"/,
  );
  await assert.rejects(run(ctx, 'inspect_colour_config', { config: 'nowhere' }), /no such colour configuration/);
});
