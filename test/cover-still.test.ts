// A library cover is kept as a file manager keeps a thumbnail (ops/registry/cover-still.ts): opening the project again
// draws nothing, and an edit draws again only the cover of what it touched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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
