// A library cover is kept as a file manager keeps a thumbnail (ops/registry/cover-still.ts): opening the project again
// draws nothing, and an edit draws again only the cover of what it touched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { coverStill } from '../ops/registry/cover-still.ts';
import { tmpProject } from './helpers.ts';

test('a cover is drawn once, kept across openings, and drawn again once its frame changes', async () => {
  const dir = tmpProject('sample');
  let drawn = 0;
  const cover = async (composition: string) => {
    const ctx = createContext(dir);
    const draw = async (out: string) => {
      drawn++;
      fs.mkdirSync(out, { recursive: true });
      const file = path.join(out, 'f.png');
      fs.writeFileSync(file, 'png');
      return [{ frame: 30, t: 1, file }];
    };
    return (await coverStill(ctx.project, ctx.outDir, { composition }, [30], 'light', draw))[0]!.file;
  };
  const a = await cover('promo');
  assert.equal(await cover('promo'), a);
  assert.equal(drawn, 1);
  assert.ok(fs.existsSync(a));
  // another composition, and the same one in an edited state, each draw once
  await cover('el-outro');
  assert.equal(drawn, 2);
  const f = path.join(dir, 'compositions/promo.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  doc.meta.background = '#123456';
  fs.writeFileSync(f, JSON.stringify(doc));
  assert.notEqual(await cover('promo'), a);
  assert.equal(drawn, 3);
});

test('parallel covers keep their own pixels when both render frame zero', async (t) => {
  const dir = tmpProject('sample');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);
  let release!: () => void;
  const bothDrawn = new Promise<void>((resolve) => {
    release = resolve;
  });
  let draws = 0;
  const cover = (composition: string) =>
    coverStill(ctx.project, ctx.outDir, { composition }, [0], 'light', async (out) => {
      fs.mkdirSync(out, { recursive: true });
      const file = path.join(out, 'f00000-light.png');
      fs.writeFileSync(file, composition);
      if (++draws === 2) release();
      await bothDrawn;
      return [{ frame: 0, t: 0, file }];
    });
  const names = ['promo', 'el-outro'];
  const covers = await Promise.all(names.map(cover));
  assert.deepEqual(
    covers.map(([s]) => fs.readFileSync(s!.file, 'utf8')),
    names,
  );
});

test('duplicate frames and matching cover keys return every time in order and draw only missing files', async (t) => {
  const dir = tmpProject('sample');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);
  const target = { composition: 'promo' };
  const fps = ctx.project.compiled(target).meta.fps;
  // Two times before the first group both have the empty frame's content key.
  const requested = [0, -1, -2, -1, 0];
  const calls: number[][] = [];
  const draw = async (out: string, frames: number[]) => {
    calls.push(frames);
    fs.mkdirSync(out, { recursive: true });
    return frames.map((frame) => {
      const file = path.join(out, `f${frame}.png`);
      fs.writeFileSync(file, 'blue');
      return { frame, t: frame / fps, file };
    });
  };
  const read = (frames = requested) => coverStill(ctx.project, ctx.outDir, target, frames, 'light', (out, missing = frames) => draw(out, missing));
  await read([0]);
  const result = await read();
  assert.deepEqual(
    result.map((s) => s.frame),
    requested,
  );
  assert.deepEqual(
    result.map((s) => s.t),
    requested.map((frame) => frame / fps),
  );
  assert.equal(new Set(result.map((s) => s.file)).size, 2);
  assert.deepEqual(await read(), result);
  assert.deepEqual(
    calls.map((frames) => frames.length),
    [1, 1],
  );
});

test('a failed draw drops its partial covers and a retry publishes a complete one', async (t) => {
  const dir = tmpProject('sample');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);
  const target = { composition: 'promo' };
  let partial = '';
  await assert.rejects(
    coverStill(ctx.project, ctx.outDir, target, [0], 'light', async (out) => {
      fs.mkdirSync(out, { recursive: true });
      partial = path.join(out, 'f0.png');
      fs.writeFileSync(partial, 'incomplete');
      throw new Error('draw failed');
    }),
    /draw failed/,
  );
  assert.equal(fs.existsSync(partial), false);
  const [cover] = await coverStill(ctx.project, ctx.outDir, target, [0], 'light', async (out) => {
    const file = path.join(out, 'f0.png');
    fs.writeFileSync(file, 'complete');
    return [{ frame: 0, t: 0, file }];
  });
  assert.equal(fs.readFileSync(cover!.file, 'utf8'), 'complete');
  assert.deepEqual(fs.readdirSync(path.join(ctx.outDir, 'tmp')), []);
});

/** The engine's fixture project: one TSX composition that imports a project component. */
function tsxProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-test-'));
  fs.cpSync(path.join(import.meta.dirname, '..', 'engine', 'fixture', 'projects', 'kiko'), dir, { recursive: true });
  return dir;
}

test('a TSX composition has covers, kept until its source or a file it imports changes', async (t) => {
  const dir = tsxProject();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let drawn = 0;
  const cover = async (frame = 30) => {
    const ctx = createContext(dir);
    const draw = async (out: string) => {
      drawn++;
      fs.mkdirSync(out, { recursive: true });
      const file = path.join(out, 'f.png');
      fs.writeFileSync(file, 'png');
      return [{ frame, t: frame / 30, file }];
    };
    return (await coverStill(ctx.project, ctx.outDir, { composition: 'acceptance' }, [frame], 'light', draw))[0]!;
  };
  const a = await cover();
  assert.equal(a.t, 1);
  assert.equal((await cover()).file, a.file);
  assert.equal(drawn, 1);
  // another frame is another cover
  await cover(60);
  assert.equal(drawn, 2);
  // the component it imports changed: drawn again
  const kiko = path.join(dir, 'components', 'kiko.tsx');
  fs.appendFileSync(kiko, '\n// changed\n');
  const b = await cover();
  assert.notEqual(b.file, a.file);
  assert.equal(drawn, 3);
  // the composition itself changed: drawn again
  const src = path.join(dir, 'compositions', 'acceptance.tsx');
  fs.writeFileSync(src, fs.readFileSync(src, 'utf8').replace('#eceef5', '#123456'));
  assert.notEqual((await cover()).file, b.file);
  assert.equal(drawn, 4);
});

test("a TSX project's cover is a still of its composition, and the Home counts its compositions", async (t) => {
  const dir = tsxProject();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);
  const asked: number[][] = [];
  // the engine is not run here: a still is a file named for its frame
  ctx.renderer.stills = async (_tg, frames, o) => {
    asked.push(frames);
    fs.mkdirSync(o.outDir, { recursive: true });
    return frames.map((frame) => {
      const file = path.join(o.outDir, `f${frame}.png`);
      fs.writeFileSync(file, `png ${frame}`);
      return { frame, t: frame / 30, file };
    });
  };
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const p = await run('open_project', { dir });
  const c = await run('project_cover', {});
  // no main: the only composition, 40% of its 120 frames
  assert.equal(c.composition, 'acceptance');
  assert.equal(c.t, '48f');
  assert.deepEqual(asked, [[48], [48]]);
  assert.deepEqual(c.cover, { light: 'out/cover/light.png', dark: 'out/cover/dark.png' });
  assert.equal(fs.readFileSync(path.join(dir, c.cover.light), 'utf8'), 'png 48');
  const listed = (await run('list_projects', {})).find((x: any) => x.id === p.id);
  assert.deepEqual(listed.cover, c.cover);
  assert.equal(listed.compositions, 1);
  // picked by hand, by its name
  const s = await run('set_cover', { composition: 'acceptance', t: '10f' });
  assert.deepEqual([s.composition, s.t], ['acceptance', '10f']);
});
