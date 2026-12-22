// A file read in a space of the project's colour configuration (docs/decisions/colour.md#input-space): chosen with
// interpret_media as ocio:<space>, told apart from the built-in camera interpretations, kept by the config's own name,
// checked before a config change could leave it without its space, drawn the same way in stills as in the engine
// (moga_format::ocio::Input::cube), and handed to an engine that reads no files with its config. The engine's own
// reading is tested in Rust (engine/src/gpu/input_tests.rs, engine/format/src/ocio/tests.rs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { colourAt, colourTable, identifyMedia, mediaTable, mediaTableFile, readDetectedInConfig } from '../ops/media-ids.ts';
import { lookOf } from '../ops/input-look.ts';
import { stillOf } from '../ops/media-read.ts';
import { mediaItem } from '../ops/media-info.ts';
import { projectColourBundle } from '../ops/project-working.ts';
import { configChange } from '../runtime/engine-colours.ts';
import { tmpProject } from './helpers.ts';

const FIXTURE = path.resolve(import.meta.dirname, '../engine/fixture/ocio/mini-v1');
type Ctx = ReturnType<typeof createContext>;
const run = (ctx: Ctx, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);

/** A project with a picture (a grey ramp) and, with `config`, the fixture's config in ACEScg. */
async function project(config = true): Promise<Ctx> {
  const ctx = createContext(tmpProject());
  const media = path.join(ctx.project.dir, 'media');
  fs.mkdirSync(media, { recursive: true });
  const png = new PNG({ width: 32, height: 4 });
  for (let x = 0; x < 32; x++)
    for (let y = 0; y < 4; y++) {
      const o = (y * 32 + x) * 4;
      png.data.set([x * 8, x * 8, x * 8, 255], o);
    }
  fs.writeFileSync(path.join(media, 'ramp.png'), PNG.sync.write(png));
  fs.writeFileSync(path.join(media, 'voice.wav'), 'not really a sound');
  if (config) await run(ctx, 'set_project_colour', { config: FIXTURE, working: 'ACEScg' });
  return ctx;
}

test('a file is read in a space of the config by its own name, told apart from the built-in interpretations', async () => {
  const ctx = await project();
  const dir = ctx.project.dir;
  // an alias, a role or another case finds the space; its own name is kept
  const r = await run(ctx, 'interpret_media', { media: 'media/ramp.png', colour: 'ocio:camera log' });
  assert.equal(r.colour, 'ocio:Camera Log');
  assert.equal(r.name, 'Camera Log');
  assert.equal(colourAt(dir, 'media/ramp.png'), 'ocio:Camera Log');
  assert.equal((await run(ctx, 'interpret_media', { media: 'media/ramp.png', colour: 'ocio:compositing_log' })).colour, 'ocio:Film Log');
  // listed, and found by the space's words
  const listed = (await run(ctx, 'list_media')) as { path: string; colour?: string }[];
  assert.equal(listed.find((m) => m.path === 'media/ramp.png')?.colour, 'ocio:Film Log');
  // a built-in id is still one, and never read through the config
  assert.equal((await run(ctx, 'interpret_media', { media: 'media/ramp.png', colour: 'logc4-awg4' })).colour, 'logc4-awg4');
  // what the engine cannot read from is refused before anything is written
  await assert.rejects(run(ctx, 'interpret_media', { media: 'media/ramp.png', colour: 'ocio:Raw' }), /data space holds no colour/);
  await assert.rejects(run(ctx, 'interpret_media', { media: 'media/ramp.png', colour: 'ocio:Nowhere' }), /Nowhere/);
  await assert.rejects(run(ctx, 'interpret_media', { media: 'media/voice.wav', colour: 'ocio:Camera Log' }), /not a video or a picture/);
  // a name without ocio: is not a config's space
  await assert.rejects(run(ctx, 'interpret_media', { media: 'media/ramp.png', colour: 'Camera Log' }), /ocio:/);
  assert.equal(colourAt(dir, 'media/ramp.png'), 'logc4-awg4');
});

test('a config space needs a config', async () => {
  const ctx = await project(false);
  await assert.rejects(
    run(ctx, 'interpret_media', { media: 'media/ramp.png', colour: 'ocio:Camera Log' }),
    /built-in colour management: choose a config first/,
  );
  assert.equal(colourAt(ctx.project.dir, 'media/ramp.png'), undefined);
});

test('a file brought in again keeps the space a person chose', async () => {
  const ctx = await project();
  const dir = ctx.project.dir;
  await run(ctx, 'interpret_media', { media: 'media/ramp.png', colour: 'ocio:Camera Log' });
  const again = identifyMedia(dir, path.join(dir, 'media', 'ramp.png'), {});
  assert.equal(again?.autoColour, undefined);
  assert.equal(colourAt(dir, 'media/ramp.png'), 'ocio:Camera Log');
});

test('a config change that would leave a file or a layer without its space is refused, naming them', async () => {
  const ctx = await project();
  const dir = ctx.project.dir;
  await run(ctx, 'interpret_media', { media: 'media/ramp.png', colour: 'ocio:Film Log (table)' });
  // a config without that space, written beside the fixture
  const other = path.join(dir, '..', `other-config-${process.pid}`);
  fs.cpSync(FIXTURE, other, { recursive: true });
  const text = fs.readFileSync(path.join(other, 'config.ocio'), 'utf8');
  fs.writeFileSync(path.join(other, 'config.ocio'), text.replace('name: Film Log (table)', 'name: Film Log (curve)'));
  const before = fs.readFileSync(path.join(dir, 'moga.json'), 'utf8');
  await assert.rejects(run(ctx, 'set_project_colour', { config: other }), (e: Error) => {
    assert.match(e.message, /media\/ramp\.png \(ocio:Film Log \(table\)/);
    assert.equal((e.cause as { code: string }).code, 'ocio/in-use');
    return true;
  });
  assert.equal(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8'), before, 'nothing is written');
  // going back to built-in colour management is refused too, while a file is read in one of its spaces
  await assert.rejects(run(ctx, 'reset_project_colour'), /built-in colour management has no colour configuration/);
  // a layer's preset counts as a file's does
  await run(ctx, 'interpret_media', { media: 'media/ramp.png', colour: null });
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'compositions', 'shot.tsx'),
    'export default (<Composition id="shot" width={64} height={64} fps={24} duration={1}><Image id="p" src="media/ramp.png" logPreset="ocio:Film Log (table)"/></Composition>);\n',
  );
  await assert.rejects(run(ctx, 'set_project_colour', { config: other }), /compositions\/shot\.tsx/);
  fs.rmSync(path.join(dir, 'compositions', 'shot.tsx'));
  // a layer's colour space transform may end in a space no file is read in (data, here): that is its own check's
  fs.writeFileSync(
    path.join(dir, 'compositions', 'cst.tsx'),
    'export default (<Composition id="cst" width={64} height={64} fps={24} duration={1}><Image id="p" src="media/ramp.png" cstTarget="ocio:Raw"/></Composition>);\n',
  );
  assert.equal((await run(ctx, 'set_project_colour', { config: other })).mode, 'config');
  fs.rmSync(path.join(dir, 'compositions', 'cst.tsx'));
  assert.equal((await run(ctx, 'reset_project_colour')).mode, 'built-in');
  fs.rmSync(other, { recursive: true, force: true });
});

test('stills are drawn with the config’s own conversion, under a look that changes with the config', async () => {
  const ctx = await project();
  const dir = ctx.project.dir;
  await run(ctx, 'interpret_media', { media: 'media/ramp.png', colour: 'ocio:Camera Log' });
  const camera = await lookOf(dir, colourAt(dir, 'media/ramp.png'));
  assert.ok(camera && camera.camera, 'a log curve is a camera’s');
  assert.match(camera.key, /^ocio-[0-9a-f]+$/);
  const file = path.join(dir, 'media', 'ramp.png');
  const drawn = PNG.sync.read(Buffer.from(await stillOf({ file }, { format: 'png', look: camera })));
  const own = PNG.sync.read(Buffer.from(await stillOf({ file }, { format: 'png' })));
  const apart = Math.max(...drawn.data.map((v, n) => Math.abs(v - own.data[n]!)));
  assert.ok(apart > 20, `drawn in Camera Log, ${apart} apart from its own colours`);
  // sRGB's own curve draws the file as its own colours
  await run(ctx, 'interpret_media', { media: 'media/ramp.png', colour: 'ocio:sRGB Encoded' });
  const srgb = await lookOf(dir, colourAt(dir, 'media/ramp.png'));
  assert.equal(srgb?.camera, false);
  const same = PNG.sync.read(Buffer.from(await stillOf({ file }, { format: 'png', look: srgb })));
  assert.ok(Math.max(...same.data.map((v, n) => Math.abs(v - own.data[n]!))) <= 2, 'sRGB Encoded is the file’s own colours');
  // another working space is another conversion: a still drawn before is not taken for one drawn after
  await run(ctx, 'interpret_media', { media: 'media/ramp.png', colour: 'ocio:Camera Log' });
  await run(ctx, 'set_project_colour', { working: 'Linear Rec.709' });
  const after = await lookOf(dir, colourAt(dir, 'media/ramp.png'));
  assert.notEqual(after?.key, camera.key);
  // a space the config lacks draws the file by its tags, as the engine does
  assert.equal(await lookOf(dir, 'ocio:Nowhere'), undefined);
});

test('a package does not carry a space of this project’s config', async () => {
  const ctx = await project();
  await run(ctx, 'interpret_media', { media: 'media/ramp.png', colour: 'ocio:Camera Log' });
  const item = await mediaItem(ctx.project, 'ramp.png');
  assert.equal(item.media?.colour, undefined);
});

test('an engine that reads no files is handed the config once, before the files that name its spaces', async () => {
  const ctx = await project();
  await run(ctx, 'interpret_media', { media: 'media/ramp.png', colour: 'ocio:Camera Log' });
  assert.deepEqual(colourTable(ctx.project.dir), { 'media/ramp.png': 'ocio:Camera Log' });
  const b = await projectColourBundle(ctx.project.dir);
  assert.ok(b);
  assert.equal(b.working, 'ACEScg');
  assert.deepEqual([...b.paths].sort(), ['luts/film-curve.spi1d', 'luts/film-look.cube']);
  const engine = {};
  const first = configChange(engine, b);
  assert.equal(first?.req.op, 'colourConfig');
  assert.equal(
    first?.bytes.length,
    b.lengths.reduce((n, l) => n + l, 0),
  );
  assert.equal(configChange(engine, b), null, 'told once');
  assert.equal(configChange(engine, null)?.req.config, null, 'and told when it goes');
  assert.equal(await projectColourBundle((await project(false)).project.dir), null);
});

/** A config whose spaces read codes through built-in camera looks (core/colour-luts), so one is the camera a file's
 * metadata names; `twice` adds a second space that reads the same way. */
function cameraConfig(twice: boolean): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-camera-config-'));
  fs.mkdirSync(path.join(dir, 'luts'));
  for (const id of ['applelog', 'clog3-cgamut'])
    fs.copyFileSync(path.resolve(import.meta.dirname, '../core/colour-luts', `${id}.cube`), path.join(dir, 'luts', `${id}.cube`));
  const space = (name: string, file: string) =>
    `  - !<ColorSpace>\n    name: ${name}\n    encoding: log\n    to_scene_reference: !<FileTransform> {src: ${file}, interpolation: tetrahedral}\n`;
  fs.writeFileSync(
    path.join(dir, 'config.ocio'),
    'ocio_profile_version: 2.1\nsearch_path: [luts]\nroles:\n  default: Linear Rec.709\n  scene_linear: Linear Rec.709\n  reference: Linear Rec.709\n  aces_interchange: ACES2065-1\n' +
      'displays:\n  sRGB:\n    - !<View> {name: Raw, colorspace: Linear Rec.709}\nactive_displays: [sRGB]\nactive_views: [Raw]\n' +
      'colorspaces:\n  - !<ColorSpace>\n    name: Linear Rec.709\n    encoding: scene-linear\n' +
      '  - !<ColorSpace>\n    name: ACES2065-1\n    encoding: scene-linear\n    to_scene_reference: !<MatrixTransform>\n' +
      '      matrix: [2.521686187, -1.134130988, -0.387555199, 0, -0.276479914, 1.372719088, -0.096239173, 0, -0.015378065, -0.152975336, 1.168353401, 0, 0, 0, 0, 1]\n' +
      space('Footage Apple', 'applelog.cube') +
      space('Footage Canon', 'clog3-cgamut.cube') +
      (twice ? space('Footage Apple Again', 'applelog.cube') : ''),
  );
  return dir;
}

/** The ramp as a file whose metadata named `detected` when it came in. */
function detectedAs(dir: string, detected: string): string {
  const id = identifyMedia(dir, path.join(dir, 'media', 'ramp.png'), {})!.id;
  const t = JSON.parse(fs.readFileSync(mediaTableFile(dir), 'utf8'));
  t[id] = { ...t[id], colour: detected, detected };
  fs.writeFileSync(mediaTableFile(dir), JSON.stringify(t));
  return id;
}

test("a camera the metadata names is read in the config's one space that draws it, and kept as said otherwise", async () => {
  const ctx = await project(false);
  const dir = ctx.project.dir;
  await run(ctx, 'set_project_colour', { config: cameraConfig(false), working: 'Linear Rec.709' });
  const id = detectedAs(dir, 'applelog');
  assert.equal(await readDetectedInConfig(dir, id), 'ocio:Footage Apple');
  assert.equal(mediaTable(dir)[id]?.colour, 'ocio:Footage Apple');
  // what the camera said stays beside it, for the library and a later restore
  assert.equal(mediaTable(dir)[id]?.detected, 'applelog');
  const listed = (await run(ctx, 'list_media')) as { path: string; colour?: string; detected?: string }[];
  assert.deepEqual(
    listed.filter((m) => m.path === 'media/ramp.png').map(({ colour, detected }) => ({ colour, detected })),
    [{ colour: 'ocio:Footage Apple', detected: 'applelog' }],
  );
  // a choice is never undone by the import's guess
  assert.equal(await readDetectedInConfig(dir, id), 'ocio:Footage Apple');
  // a camera no space draws keeps the built-in interpretation
  const other = detectedAs(dir, 'logc4-awg4');
  assert.equal(await readDetectedInConfig(dir, other), 'logc4-awg4');
});

test('two spaces that draw the same camera are a choice for the person, not the import', async () => {
  const ctx = await project(false);
  const dir = ctx.project.dir;
  await run(ctx, 'set_project_colour', { config: cameraConfig(true), working: 'Linear Rec.709' });
  const id = detectedAs(dir, 'applelog');
  assert.equal(await readDetectedInConfig(dir, id), 'applelog');
  assert.equal(mediaTable(dir)[id]?.colour, 'applelog');
});

test('without a config the camera is read by its built-in interpretation', async () => {
  const ctx = await project(false);
  const id = detectedAs(ctx.project.dir, 'applelog');
  assert.equal(await readDetectedInConfig(ctx.project.dir, id), 'applelog');
});

test("project_colour lists the spaces a file can be read in, and media_look hands a page a file's look", async () => {
  const ctx = await project();
  const c = await run(ctx, 'project_colour');
  const inputs = (c.inputs as { name: string }[]).map((i) => i.name);
  assert.ok(inputs.includes('Camera Log') && inputs.includes('ACEScg'), JSON.stringify(inputs));
  assert.ok(!inputs.includes('Raw'), 'a data space holds no colour');
  // a space defined both ways is a colour space transform's target too
  assert.equal((c.inputs as { name: string; usable: boolean }[]).find((i) => i.name === 'ACEScg')?.usable, true);
  assert.equal(await run(ctx, 'media_look', { media: 'media/ramp.png' }), null);
  await run(ctx, 'interpret_media', { media: 'media/ramp.png', colour: 'ocio:Camera Log' });
  const look = await run(ctx, 'media_look', { media: 'media/ramp.png' });
  assert.deepEqual({ key: look.key, cube: look.cube }, await lookOf(ctx.project.dir, 'ocio:Camera Log').then((l) => ({ key: l!.key, cube: l!.cube })));
  // a built-in interpretation's table the page finds by its id
  await run(ctx, 'interpret_media', { media: 'media/ramp.png', colour: 'logc4-awg4' });
  assert.deepEqual(await run(ctx, 'media_look', { media: 'media/ramp.png' }), { key: 'logc4-awg4', camera: true });
});
