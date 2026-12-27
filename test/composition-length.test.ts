// A composition's length is written in seconds or in whole frames at its fps (docs/motion-spec.md#timing-in-a-moga-tsx-composition).
// Everything that reads it reads both: written in frames it was once exported as one frame (#3104).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { findElement } from '../core/tsx-attr.ts';
import { windowOf } from '../core/tsx-time.ts';
import { clipSpan } from '../core/tsx-tracks.ts';
import { formatOf } from '../core/tsx-tree.ts';
import { tsxWorld } from '../core/tsx-world.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { range, toFrame } from '../ops/registry/inputs.ts';
import { compositionLength } from '../ops/tsx-length.ts';
import { tsxSummary } from '../ops/tsx-list.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { tsxWhere } from '../ops/tsx-where.ts';
import { tmpProject } from './helpers.ts';

const film = (duration: string, fps = ' fps={25}') =>
  `export default (\n  <Composition id="film" width={320} height={180}${fps} ${duration}>\n    <Rect id="r" w={50} h={50} fill="#ffffff" />\n  </Composition>\n);\n`;

test('a length written in frames is read as the seconds it is, by all that read it', (t) => {
  const dir = tmpProject('launch');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'compositions', 'film.tsx');
  const read = (rel: string) => parseTsx(fs.readFileSync(path.join(dir, rel), 'utf8'));
  for (const [source, seconds, frames] of [
    [film('duration="90f"'), 3.6, 90],
    [film(`duration={"90f"}`), 3.6, 90],
    [film('duration={3.6}'), 3.6, 90],
    [film('duration="3.6"'), 3.6, 90],
    [film('duration="1f"'), 0.04, 1],
    // a rate over 1001: exactly as many frames as written
    [film('duration="90f"', ' fps={29.97}'), 3.003, 90],
    // the format's own rate where none is written
    [film('duration="90f"', ''), 3, 90],
  ] as const) {
    fs.writeFileSync(file, source);
    const ctx = createContext(dir);
    const tree = read('compositions/film.tsx');
    const el = findElement(tree, 'r');
    assert.ok(!('why' in el));
    const w = windowOf(tree, el.path);
    const read3 = {
      format: formatOf(tree)!.duration,
      list: tsxSummary(ctx.project, 'film').duration,
      where: tsxWhere(ctx.project, 'film')!.duration,
      placed: compositionLength(dir)('compositions/film.tsx'),
      feedback: tsxWorld(read, 'compositions/film.tsx')!.duration,
      window: 'why' in w ? w.why : w.end,
    };
    assert.deepEqual(read3, { format: seconds, list: seconds, where: seconds, placed: seconds, feedback: seconds, window: seconds }, source);
    assert.equal(clipSpan(tree, el.el)!.to, frames, source);
    // what an export draws, and its last frame
    assert.equal(range(ctx, { composition: 'film' }).frames, frames, source);
    assert.equal(toFrame(ctx, { composition: 'film' }, 99), frames - 1, source);
  }
});

test('set_format answers the length a composition in frames has at its new rate', async (t) => {
  const dir = tmpProject('launch');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film('duration="90f"'));
  const r = await registry.run('set_format', { composition: 'film', fps: 30 }, createContext(dir));
  assert.equal((r as { meta: { duration: number } }).meta.duration, 3);
});
