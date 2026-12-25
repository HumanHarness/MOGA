// A cover is kept as a file manager keeps a thumbnail (ops/covers.ts): opening the project again draws nothing, an
// edit draws again only the cover of what it touched, and a card gets it shrunk to its width as a WebP.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { covers, coversDir } from '../ops/covers.ts';
import { bakeFrameKeyer, fingerprint } from '../core/bake-key.ts';
import { editFilm } from './film.ts';
import { filmProject, jsonProject } from './helpers.ts';

/** The clock the sample's and the fixture's compositions count frames at. */
const FPS = 30;

/** The test film (teaser), and a second one beside it (short). */
function twoFilms() {
  const dir = filmProject();
  fs.writeFileSync(path.join(dir, 'compositions/short.tsx'), 'export default <Composition id="short" width={640} height={360} duration={2} fps={30} />;\n');
  return dir;
}

test('a cover is drawn once, kept across openings, and drawn again once its frame changes', async () => {
  const dir = twoFilms();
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
    return (await covers(ctx.project, ctx.outDir, { composition }, [30], FPS, 'light', draw))[0]!.file;
  };
  const a = await cover('teaser');
  assert.equal(await cover('teaser'), a);
  assert.equal(drawn, 1);
  assert.ok(fs.existsSync(a));
  // another composition, and the same one in an edited state, each draw once
  await cover('short');
  assert.equal(drawn, 2);
  editFilm(dir, (text) => text.replace('background="{md.sys.color.surface}"', 'background="#123456"'));
  assert.notEqual(await cover('teaser'), a);
  assert.equal(drawn, 3);
});

test('a cover kept by a version that drew the same frame differently is drawn again', async (t) => {
  const dir = jsonProject('sample');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);
  const named = (version: string) => `${fingerprint([version, '', bakeFrameKeyer(ctx.project.compiled({ composition: 'promo' }), 'light')(30)])}.png`;
  const kept = path.join(coversDir(ctx.outDir), named('cover-v2'));
  fs.mkdirSync(path.dirname(kept), { recursive: true });
  fs.writeFileSync(kept, 'blank');
  const [cover] = await covers(ctx.project, ctx.outDir, { composition: 'promo' }, [30], FPS, 'light', async (out) => {
    const file = path.join(out, 'f.png');
    fs.writeFileSync(file, 'drawn');
    return [{ frame: 30, t: 1, file }];
  });
  assert.equal(fs.readFileSync(cover!.file, 'utf8'), 'drawn');
  assert.equal(path.basename(cover!.file), named('cover-v3'));
});

test('parallel covers keep their own pixels when both render frame zero', async (t) => {
  const dir = twoFilms();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);
  let release!: () => void;
  const bothDrawn = new Promise<void>((resolve) => {
    release = resolve;
  });
  let draws = 0;
  const cover = (composition: string) =>
    covers(ctx.project, ctx.outDir, { composition }, [0], FPS, 'light', async (out) => {
      fs.mkdirSync(out, { recursive: true });
      const file = path.join(out, 'f00000-light.png');
      fs.writeFileSync(file, composition);
      if (++draws === 2) release();
      await bothDrawn;
      return [{ frame: 0, t: 0, file }];
    });
  const names = ['teaser', 'short'];
  const both = await Promise.all(names.map(cover));
  assert.deepEqual(
    both.map(([s]) => fs.readFileSync(s!.file, 'utf8')),
    names,
  );
});

test('duplicate frames and matching cover keys return every time in order and draw only missing files', async (t) => {
  const dir = twoFilms();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);
  const target = { composition: 'teaser' };
  const fps = FPS;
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
  const read = (frames = requested) => covers(ctx.project, ctx.outDir, target, frames, fps, 'light', (out, missing = frames) => draw(out, missing));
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
  assert.equal(new Set(result.map((s) => s.file)).size, 3);
  assert.deepEqual(await read(), result);
  assert.deepEqual(calls, [[0], [-1, -2]]);
});

test('a failed draw drops its partial covers and a retry publishes a complete one', async (t) => {
  const dir = twoFilms();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);
  const target = { composition: 'teaser' };
  let partial = '';
  await assert.rejects(
    covers(ctx.project, ctx.outDir, target, [0], FPS, 'light', async (out) => {
      fs.mkdirSync(out, { recursive: true });
      partial = path.join(out, 'f0.png');
      fs.writeFileSync(partial, 'incomplete');
      throw new Error('draw failed');
    }),
    /draw failed/,
  );
  assert.equal(fs.existsSync(partial), false);
  const [cover] = await covers(ctx.project, ctx.outDir, target, [0], FPS, 'light', async (out) => {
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
  const project = path.join(import.meta.dirname, '..', 'engine', 'fixture', 'projects', 'kiko');
  fs.mkdirSync(path.join(dir, 'compositions'));
  for (const file of ['moga.json', 'components', 'compositions/acceptance.tsx']) {
    fs.cpSync(path.join(project, file), path.join(dir, file), { recursive: true });
  }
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
    return (await covers(ctx.project, ctx.outDir, { composition: 'acceptance' }, [frame], FPS, 'light', draw))[0]!;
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
      fs.writeFileSync(file, png(1080, 640));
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
  assert.deepEqual(c.cover, { light: 'out/cover/light.webp', dark: 'out/cover/dark.webp' });
  assert.equal(PNG.sync.read(fs.readFileSync(path.join(dir, 'out/cover/light.png'))).width, 1080);
  const listed = (await run('list_projects', {})).find((x: any) => x.id === p.id);
  assert.deepEqual(listed.cover, c.cover);
  assert.equal(listed.compositions, 1);
  // picked by hand, by its name
  const s = await run('set_cover', { composition: 'acceptance', t: '10f' });
  assert.deepEqual([s.composition, s.t], ['acceptance', '10f']);
});

/** A WebP's width, from its first chunk (lossy VP8, lossless VP8L or extended VP8X). */
function webpWidth(b: Buffer) {
  const kind = b.subarray(12, 16).toString();
  if (kind === 'VP8 ') return b.readUInt16LE(26) & 0x3fff;
  if (kind === 'VP8L') return (b.readUInt16LE(21) & 0x3fff) + 1;
  return b.readUIntLE(24, 3) + 1;
}

/** A whole PNG `w` × `h` of one colour, as the engine would draw a frame. */
function png(w: number, h: number) {
  const p = new PNG({ width: w, height: h });
  p.data.fill(200);
  return PNG.sync.write(p);
}

test('a card gets its cover shrunk to its width as a WebP, kept without the whole one', async (t) => {
  const dir = twoFilms();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);
  let drawn = 0;
  const draw = async (out: string, frames: number[]) => {
    drawn++;
    fs.mkdirSync(out, { recursive: true });
    return frames.map((frame) => {
      const file = path.join(out, `f${frame}.png`);
      fs.writeFileSync(file, png(1920, 1080));
      return { frame, t: frame / 30, file };
    });
  };
  const ask = (width?: 320 | 640) => covers(ctx.project, ctx.outDir, { composition: 'teaser' }, [30], FPS, 'light', draw, width);
  const [card] = await ask(640);
  assert.match(card!.file, /@640\.webp$/);
  const webp = fs.readFileSync(card!.file);
  assert.equal(webp.subarray(8, 12).toString(), 'WEBP');
  assert.equal(webpWidth(webp), 640);
  // the whole one is kept beside it, and another width is shrunk from it without drawing
  const [whole] = await ask();
  assert.match(whole!.file, /\.png$/);
  assert.equal(PNG.sync.read(fs.readFileSync(whole!.file)).width, 1920);
  const [small] = await ask(320);
  assert.match(small!.file, /@320\.webp$/);
  assert.equal(drawn, 1);
  // a card's cover answers on its own once the whole one was let go of
  fs.rmSync(whole!.file);
  assert.equal((await ask(640))[0]!.file, card!.file);
  assert.equal(drawn, 1);
});

test('still: width shrinks a cover, and is refused without one', async (t) => {
  const dir = twoFilms();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);
  ctx.renderer.stills = async (_tg, frames, o) => {
    fs.mkdirSync(o.outDir, { recursive: true });
    return frames.map((frame) => {
      const file = path.join(o.outDir, `f${frame}.png`);
      fs.writeFileSync(file, png(1280, 720));
      return { frame, t: frame / 30, file };
    });
  };
  const [s] = (await registry.run('still', { composition: 'teaser', t: [1], cover: true, width: 320 }, ctx)) as { file: string }[];
  assert.match(s.file, /^out\/covers\/.+@320\.webp$/);
  await assert.rejects(registry.run('still', { composition: 'teaser', t: [1], width: 320 }, ctx), /width is for a cover/);
});

test('a cover drawn at the width asked (the engine shrinks on the GPU) is kept at it alone', async (t) => {
  const dir = twoFilms();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);
  const asked: (number | undefined)[] = [];
  const draw = async (out: string, frames: number[], width?: number) => {
    asked.push(width);
    fs.mkdirSync(out, { recursive: true });
    return frames.map((frame) => {
      const file = path.join(out, `f${frame}.png`);
      fs.writeFileSync(file, png(width ?? 1920, width ? Math.round((width * 9) / 16) : 1080));
      return { frame, t: frame / 30, file };
    });
  };
  const [card] = await covers(ctx.project, ctx.outDir, { composition: 'teaser' }, [30], FPS, 'light', draw, 640);
  assert.deepEqual(asked, [640]);
  assert.equal(webpWidth(fs.readFileSync(card!.file)), 640);
  assert.deepEqual(
    fs.readdirSync(path.dirname(card!.file)).filter((f) => !f.startsWith('.')),
    [path.basename(card!.file)],
    'no whole PNG beside it',
  );
  // asked whole, it is drawn whole
  const [whole] = await covers(ctx.project, ctx.outDir, { composition: 'teaser' }, [30], FPS, 'light', draw);
  assert.deepEqual(asked, [640, undefined]);
  assert.equal(PNG.sync.read(fs.readFileSync(whole!.file)).width, 1920);
});
