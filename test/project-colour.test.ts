// A project's colour configuration (ops/project-colour.ts, docs/decisions/colour.md#project-colour): chosen, copied
// into the project so it travels, checked before anything is written, reported with a recovery when its copy breaks,
// and reset without touching media. The working-space check itself is tested in Rust
// (engine/format/src/ocio/tests.rs); drawing in it in engine/src/gpu/working_tests.rs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { projectContents } from '../ops/project-package.ts';
import { projectWorking } from '../ops/project-working.ts';
import { workingChange } from '../runtime/engine-colours.ts';
import { tmpProject } from './helpers.ts';

const FIXTURE = path.resolve(import.meta.dirname, '../engine/fixture/ocio/mini-v1');
type Ctx = ReturnType<typeof createContext>;
const run = (ctx: Ctx, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);
const config = (ctx: Ctx) => JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'moga.json'), 'utf8'));
/** ACES AP1 (ACEScg) to BT.709, rows, as the fixture's config writes it. */
const AP1_TO_BT709 = [
  [1.70505099, -0.62179212, -0.08325887],
  [-0.13025642, 1.14080474, -0.01054832],
  [-0.02400336, -0.12896889, 1.15297225],
];
const product = (a: number[][], b: number[][]) => a.map((r) => [0, 1, 2].map((j) => r.reduce((n, v, k) => n + v * b[k][j], 0)));
const near = (a: number[][], b: number[][], tol: number) => a.flat().every((v, n) => Math.abs(v - b.flat()[n]) <= tol);
const IDENTITY = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

test('a project keeps MOGA built-in colour management until a config is chosen, and nothing is written for it', async () => {
  const ctx = createContext(tmpProject());
  const before = fs.readFileSync(path.join(ctx.project.dir, 'moga.json'), 'utf8');
  assert.deepEqual(await run(ctx, 'project_colour'), { mode: 'built-in' });
  assert.equal(fs.readFileSync(path.join(ctx.project.dir, 'moga.json'), 'utf8'), before);
  assert.equal(fs.existsSync(path.join(ctx.project.dir, 'media', 'colour')), false);
  // every engine is told nothing: it starts in BT.709's working space
  assert.equal(projectWorking(ctx.project.dir), null);
  assert.equal(workingChange({}, projectWorking(ctx.project.dir)), null);
  await assert.rejects(run(ctx, 'set_project_colour', { working: 'ACEScg' }), /built-in colour management: choose a config first/);
});

test('choosing a config copies it whole into the project and keeps the working space with its matrix', async () => {
  const ctx = createContext(tmpProject());
  const r = await run(ctx, 'set_project_colour', { config: FIXTURE, working: 'ap1' });
  assert.equal(r.mode, 'config');
  assert.equal(r.config, 'media/colour/mini-v1/config.ocio');
  assert.equal(r.working, 'ACEScg');
  assert.equal(r.name, 'moga-mini-v1');
  assert.equal(r.version, '2.1');
  assert.equal(r.problem, undefined);
  assert.deepEqual(
    r.choices.filter((c: { ok: boolean }) => c.ok).map((c: { name: string }) => c.name),
    ['Linear Rec.709', 'ACES2065-1', 'ACEScg'],
  );
  assert.match(r.choices.find((c: { name: string }) => c.name === 'Camera Log').why, /not linear light/);
  for (const f of ['config.ocio', 'luts/film-look.cube', 'luts/film-curve.spi1d'])
    assert.deepEqual(fs.readFileSync(path.join(ctx.project.dir, 'media/colour/mini-v1', f)), fs.readFileSync(path.join(FIXTURE, f)), f);
  const kept = config(ctx).colour;
  assert.deepEqual(Object.keys(kept), ['config', 'working', 'fromBt709']);
  assert.ok(near(product(AP1_TO_BT709, kept.fromBt709), IDENTITY, 2e-6), 'BT.709 to AP1');
  assert.deepEqual(projectWorking(ctx.project.dir), kept.fromBt709);
  const told = workingChange({}, projectWorking(ctx.project.dir));
  assert.deepEqual(told, { op: 'working', fromBt709: kept.fromBt709 });

  // the same config again is the same copy; another working space changes only the setting
  const again = await run(ctx, 'set_project_colour', { config: FIXTURE, working: 'scene_linear' });
  assert.equal(again.config, 'media/colour/mini-v1/config.ocio');
  assert.equal(again.working, 'Linear Rec.709');
  assert.ok(near(config(ctx).colour.fromBt709, IDENTITY, 2e-6));
  assert.deepEqual(fs.readdirSync(path.join(ctx.project.dir, 'media/colour')), ['mini-v1']);
});

test('what cannot be used is refused before anything is written', async () => {
  const ctx = createContext(tmpProject());
  const before = fs.readFileSync(path.join(ctx.project.dir, 'moga.json'), 'utf8');
  for (const [working, why] of [
    ['Camera Log', /not linear light.*linear spaces are Linear Rec\.709, ACES2065-1, ACEScg/],
    ['sRGB Display', /display-referred/],
    ['Raw', /data space/],
    ['Nowhere', /no colour space, alias or role "Nowhere"/],
  ] as const)
    await assert.rejects(run(ctx, 'set_project_colour', { config: FIXTURE, working }), why, working);
  const broken = path.join(ctx.project.dir, 'elsewhere');
  fs.cpSync(FIXTURE, broken, { recursive: true });
  fs.rmSync(path.join(broken, 'luts/film-look.cube'));
  await assert.rejects(
    run(ctx, 'set_project_colour', { config: broken, working: 'ACEScg' }),
    (e: Error & { cause?: { code?: string } }) => e.cause?.code === 'ocio/missing-file',
  );
  assert.equal(fs.readFileSync(path.join(ctx.project.dir, 'moga.json'), 'utf8'), before);
  assert.equal(fs.existsSync(path.join(ctx.project.dir, 'media', 'colour')), false);
});

test('a broken or stale copy is reported with a recovery, and reset goes back to built-in keeping media', async () => {
  const ctx = createContext(tmpProject());
  await run(ctx, 'set_project_colour', { config: FIXTURE, working: 'ACEScg' });
  const copy = path.join(ctx.project.dir, 'media/colour/mini-v1');
  const media = path.join(ctx.project.dir, 'media', 'clip.txt');
  fs.writeFileSync(media, 'footage');

  // a LUT missing from the copy (deleted, or still syncing from another device)
  const lut = fs.readFileSync(path.join(copy, 'luts/film-look.cube'));
  fs.rmSync(path.join(copy, 'luts/film-look.cube'));
  const missing = await run(ctx, 'project_colour');
  assert.equal(missing.problem.code, 'ocio/missing-file');
  assert.match(missing.problem.recovery, /set_project_colour.*reset_project_colour/);
  fs.writeFileSync(path.join(copy, 'luts/film-look.cube'), lut);
  assert.equal((await run(ctx, 'project_colour')).problem, undefined);

  // moga.json's matrix no longer what the config gives
  const m = config(ctx);
  m.colour.fromBt709[0][0] += 0.01;
  fs.writeFileSync(path.join(ctx.project.dir, 'moga.json'), JSON.stringify(m));
  assert.equal((await run(ctx, 'project_colour')).problem.code, 'ocio/stale');

  assert.deepEqual(await run(ctx, 'reset_project_colour'), { mode: 'built-in' });
  assert.equal(config(ctx).colour, undefined);
  assert.equal(fs.existsSync(copy), false);
  assert.equal(fs.readFileSync(media, 'utf8'), 'footage');
  assert.deepEqual(await run(ctx, 'reset_project_colour'), { mode: 'built-in' });
});

test('replacing the config removes the old copy; a clean copy of the project reads the same config', async () => {
  const ctx = createContext(tmpProject());
  await run(ctx, 'set_project_colour', { config: FIXTURE, working: 'ACEScg' });
  const other = path.join(ctx.project.dir, 'imports', 'studio-v2');
  fs.cpSync(FIXTURE, other, { recursive: true });
  fs.appendFileSync(path.join(other, 'config.ocio'), '\n# a newer revision\n');
  const r = await run(ctx, 'set_project_colour', { config: path.join(other, 'config.ocio') });
  assert.equal(r.config, 'media/colour/studio-v2/config.ocio');
  assert.equal(r.working, 'ACEScg', 'the working space chosen before carries over');
  assert.deepEqual(fs.readdirSync(path.join(ctx.project.dir, 'media/colour')), ['studio-v2']);

  // a second computer: the project folder alone, the config's source gone
  fs.rmSync(path.join(ctx.project.dir, 'imports'), { recursive: true });
  const second = tmpProject();
  fs.cpSync(ctx.project.dir, second, { recursive: true });
  const there = await run(createContext(second), 'project_colour');
  assert.equal(there.fingerprint, r.fingerprint);
  assert.deepEqual(there.workingSpace, r.workingSpace);
  assert.deepEqual(projectWorking(second), projectWorking(ctx.project.dir));
});

test('a project package carries the colour configuration in use and leaves other copies out', async () => {
  const ctx = createContext(tmpProject());
  await run(ctx, 'set_project_colour', { config: FIXTURE, working: 'ACEScg' });
  fs.mkdirSync(path.join(ctx.project.dir, 'media/colour/old'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'media/colour/old/config.ocio'), 'ocio_profile_version: 2\n');
  const { files, skipped } = projectContents(ctx.project);
  for (const f of ['config.ocio', 'luts/film-look.cube', 'luts/film-curve.spi1d']) assert.ok(`media/colour/mini-v1/${f}` in files, f);
  assert.ok(!('media/colour/old/config.ocio' in files));
  assert.match(skipped.find((s) => s.path === 'media/colour/old/config.ocio')!.why, /colour configuration/);
});

test('a config folder sent whole (from a browser) is copied as a picked one is, and only its own files are taken', async () => {
  const ctx = createContext(tmpProject());
  const files: { path: string; data: string }[] = [];
  const walk = (dir: string, at: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = at ? `${at}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), rel);
      else if (/\.(ocio|cube|spi1d)$/.test(e.name)) files.push({ path: rel, data: fs.readFileSync(path.join(dir, e.name)).toString('base64') });
    }
  };
  walk(FIXTURE, '');
  await assert.rejects(
    run(ctx, 'set_project_colour', { files: [...files, { path: '../escape.cube', data: '' }], name: 'mini-v1' }),
    /not a file of a colour configuration/,
  );
  await assert.rejects(run(ctx, 'set_project_colour', { files: files.filter((f) => !f.path.endsWith('.ocio')), name: 'mini-v1' }), /no \.ocio config/);
  assert.equal(fs.existsSync(path.join(ctx.project.dir, 'media', 'colour')), false);
  const r = await run(ctx, 'set_project_colour', { files, name: 'mini-v1', working: 'ACEScg' });
  assert.equal(r.config, 'media/colour/mini-v1/config.ocio');
  assert.equal(r.working, 'ACEScg');
  assert.equal(r.problem, undefined);
  assert.ok(fs.existsSync(path.join(ctx.project.dir, 'media', 'colour', 'mini-v1', 'luts', 'film-look.cube')));
});
