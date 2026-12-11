// The pixel oracle for the monkey (docs/decisions/render-graph.md, "Operations as states and actions"): random operations
// from test/monkey/catalogue.ts on the project in test/monkey/project.ts, and after each one every frame of the film
// rendered in a second project from an empty cache. A frame key names pixels: one key showing two different pictures,
// in any two revisions, is a key that missed an input (a stale frame the cache would serve). Two pictures differ when a
// pixel differs beyond anti-aliasing (pixelmatch): an edge Chromium composites otherwise is counted, not failed.
// test/monkey.test.ts compares keys with a cold project's only, so a key that misses an input there misses it cold too,
// and passes. Keys that change while the pixels do not cost a render only; the test counts them, without failing.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { bakeFrameKeyer } from '../core/bake-key.ts';
import { frameRange } from '../core/core.ts';
import { createContext } from '../ops/context.ts';
import { frameKeys } from '../ops/frame-keys.ts';
import { registry } from '../ops/registry.ts';
import { ROOT } from './monkey/catalogue.ts';
import { monkeyProject, random, type Media } from './monkey/project.ts';
import { test } from './slow-test.ts';

const STEPS = Number(process.env.MONKEY_STEPS ?? 150);

test(`monkey pixels: over ${STEPS} random operations, no frame key shows two different pictures`, { timeout: 30 * 60_000 }, async () => {
  const media = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-monkey-media-'));
  const ffmpeg = (out: string, ...args: string[]) => {
    execFileSync('ffmpeg', ['-loglevel', 'error', ...args, path.join(media, out)]);
    return path.join(media, out);
  };
  // Every source frame of a video differs (a frame counter over a test pattern), each a key frame so any `in` decodes
  // exactly; the two videos and the two pictures are different patterns.
  const video = (src: string, out: string) =>
    ffmpeg(out, '-f', 'lavfi', '-i', `${src}=size=64x40:rate=4:duration=8`, '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-g', '1');
  const picture = (src: string, out: string) => ffmpeg(out, '-f', 'lavfi', '-i', `${src}=size=48x32`, '-frames:v', '1');
  const files: Media = {
    'clip.mp4': video('testsrc2', 'clip.mp4'),
    'clip2.mp4': video('testsrc', 'clip2.mp4'),
    'pic.png': picture('smptebars', 'pic.png'),
    'pic2.png': picture('rgbtestsrc', 'pic2.png'),
  };
  const p = await monkeyProject(files);
  const coldDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-monkey-cold-'));
  fs.writeFileSync(path.join(coldDir, 'moga.json'), JSON.stringify({ name: 'monkey cold' }));
  fs.mkdirSync(path.join(coldDir, 'compositions'));
  const cold = createContext(coldDir);
  try {
    const r = random(Number(process.env.MONKEY_SEED ?? 7));
    // What each key has shown, and where first.
    type Shown = { pixels: string; png: PNG; at: string };
    const shown = { render: new Map<string, Shown>(), bake: new Map<string, Shown>() };
    let previous: { pixels: string[]; render: string[]; bake: string[] } | undefined;
    const extra = { render: 0, bake: 0, frames: 0 };
    const edges = { render: 0, bake: 0 };
    for (let i = 0; i <= STEPS; i++) {
      // Step 0 is the project as made.
      const label = i === 0 ? 'the project as made' : (await p.step(r, i)).label;
      const c = p.ctx.project.compiled({ composition: ROOT });
      const ns = Array.from({ length: c.frames }, (_, n) => n);
      // Each in the theme the cold render draws: the film's own (bake and render take it when no theme is given).
      const keys = { render: frameKeys(c, ns, { scale: 1, quality: 97, alpha: true, dir: p.dir }), bake: ns.map(bakeFrameKeyer(c, c.meta.theme ?? 'light')) };
      // The media files as they are now, and the media table: the project names a file by its id once it has read a
      // document naming it by path (ops/media-ids.ts), and without the table the cold project would draw no picture.
      fs.rmSync(path.join(coldDir, 'media'), { recursive: true, force: true });
      fs.cpSync(path.join(p.dir, 'media'), path.join(coldDir, 'media'), { recursive: true });
      // The project's own tokens, and moga.json that names their file.
      const tokens = (JSON.parse(fs.readFileSync(path.join(p.dir, 'moga.json'), 'utf8')) as { tokens?: string }).tokens;
      if (tokens) {
        fs.copyFileSync(path.join(p.dir, tokens), path.join(coldDir, tokens));
        fs.writeFileSync(path.join(coldDir, 'moga.json'), JSON.stringify({ name: 'monkey cold', tokens }));
      }
      fs.mkdirSync(path.join(coldDir, 'library'), { recursive: true });
      fs.copyFileSync(path.join(p.dir, 'library', 'media.json'), path.join(coldDir, 'library', 'media.json'));
      // A preview frame's key names no file stamp (core/bake-key.ts: a file changed in place is baked again by hand),
      // so it is held to one picture only while the media files' bytes stay the same.
      const bytes = createHash('sha256')
        .update(
          p
            .mediaFiles()
            .map(
              (f) =>
                f +
                '=' +
                createHash('sha256')
                  .update(fs.readFileSync(path.join(p.dir, f)))
                  .digest('hex'),
            )
            .join('\n'),
        )
        .digest('hex');
      // The same compositions: one deleted or renamed goes, and the nested ones come before the film, which names them.
      const names = p.names();
      for (const name of cold.project.list('compositions')) if (!names.includes(name)) await registry.run('delete_composition', { name }, cold);
      for (const name of [...names.filter((n) => n !== ROOT), ROOT])
        await registry.run('put_composition', { name, composition: JSON.parse(p.read(name)) }, cold);
      fs.rmSync(cold.renderer.cacheDir(), { recursive: true, force: true });
      const target = { composition: ROOT };
      const out = await cold.renderer
        .run(cold.renderer.renderToCache(target, { range: frameRange(cold.project.compiled(target)), scale: 1, quality: 97, alpha: true, workers: 1 }))
        .catch((e: unknown) => {
          if (process.env.MONKEY_OUT) {
            fs.mkdirSync(process.env.MONKEY_OUT, { recursive: true });
            for (const name of names)
              fs.copyFileSync(path.join(cold.project.dir, 'compositions', name + '.json'), path.join(process.env.MONKEY_OUT, name + '.json'));
          }
          throw new Error(`rendering the film after ${label} failed: ${(e as Error).message}`, { cause: e });
        });
      assert.equal(out.cached, 0);
      const pngs = out.files.map((f) => PNG.sync.read(fs.readFileSync(f)));
      const pixels = pngs.map((png) => createHash('sha256').update(png.data).digest('hex'));
      assert.equal(pixels.length, ns.length);
      for (const kind of ['render', 'bake'] as const)
        keys[kind].forEach((k, n) => {
          const key = kind === 'bake' ? k + ' ' + bytes : k;
          const before = shown[kind].get(key);
          if (before && before.pixels !== pixels[n]) {
            const { width: w, height: h } = pngs[n]!;
            // Pixels that differ, anti-aliased edges left out.
            // (a picture of another size differs everywhere: one key named two sizes)
            const differ =
              before.png.width === w && before.png.height === h ? pixelmatch(before.png.data, pngs[n]!.data, null, w, h, { threshold: 0.1 }) : w * h;
            // The same picture with an edge anti-aliased otherwise: the page's order of an element that is not live
            // then (a restack) can change how Chromium composites an edge.
            if (differ === 0) return void edges[kind]++;
            if (process.env.MONKEY_OUT) {
              fs.mkdirSync(process.env.MONKEY_OUT, { recursive: true });
              fs.writeFileSync(path.join(process.env.MONKEY_OUT, `${kind}-${n}-before.png`), PNG.sync.write(before.png));
              fs.writeFileSync(path.join(process.env.MONKEY_OUT, `${kind}-${n}-after.png`), PNG.sync.write(pngs[n]!));
            }
            assert.fail(
              `${kind} key of frame ${n} after ${label} shows other pixels than it did after ${before.at} (${differ} of ${w * h} differ beyond anti-aliasing): the key misses an input`,
            );
          }
          if (!before) shown[kind].set(key, { pixels: pixels[n]!, png: pngs[n]!, at: `${label} (frame ${n})` });
        });
      if (previous && previous.pixels.length === pixels.length)
        pixels.forEach((px, n) => {
          if (px !== previous!.pixels[n]) return;
          extra.frames++;
          if (keys.render[n] !== previous!.render[n]) extra.render++;
          if (keys.bake[n] !== previous!.bake[n]) extra.bake++;
        });
      previous = { pixels, ...keys };
    }
    // Precision, for the record: of the frames whose pixels an operation left alone, how many it made render again.
    console.log(
      `monkey pixels: of ${extra.frames} frames an operation left unchanged, render keys changed for ${extra.render}, preview keys for ${extra.bake}`,
    );
    console.log(`monkey pixels: kept keys whose frame differed in anti-aliased edges only: render ${edges.render}, preview ${edges.bake}`);
  } finally {
    await p.ctx.renderer.close();
    await cold.renderer.close();
    p.remove();
    fs.rmSync(cold.project.dir, { recursive: true, force: true });
    fs.rmSync(media, { recursive: true, force: true });
  }
});
