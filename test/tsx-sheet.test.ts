// The contact sheet of a film in TSX (ops/registry/sheet.ts): it shows every part of the film, in order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { editFilm } from './film.ts';
import { filmProject } from './helpers.ts';

test("a TSX film's contact sheet has frames of each of its groups, and of the film when it has more of its own", async (t) => {
  const ctx = createContext(filmProject());
  t.after(() => ctx.renderer.close());
  let asked: number[] = [];
  // the engine is not run here: a still is one flat picture named for its frame
  ctx.renderer.stills = async (_target, frames, o) => {
    asked = frames;
    fs.mkdirSync(o.outDir!, { recursive: true });
    return frames.map((frame) => {
      const file = path.join(o.outDir!, `f${frame}.png`);
      fs.writeFileSync(file, PNG.sync.write(new PNG({ width: 64, height: 36 })));
      return { frame, t: frame / 30, file };
    });
  };
  const sheet = async () => (await registry.run('sheet', { composition: 'teaser', per: 2 }, ctx)) as { file: string };
  const { file } = await sheet();
  assert.ok(fs.statSync(path.join(ctx.project.dir, file)).size > 0);
  // intro, team, action and endcard, each 80 frames: its middle and its last
  assert.deepEqual(asked, [40, 79, 120, 159, 200, 239, 280, 319]);
  editFilm(ctx.project.dir, (s) => s.replace('    <Group id="intro"', '    <Rect id="ground" h={10} w={10} />\n    <Group id="intro"'));
  await sheet();
  assert.ok(asked.includes(160), 'the middle of the film too');
});
