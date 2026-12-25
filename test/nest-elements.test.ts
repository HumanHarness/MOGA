// nest_elements (ops/registry/tsx-nest.ts): the frame drawn is the same before and after elements move into a composition
// of their own, keyframes included. What it writes is test/tsx-nest.test.ts.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const { PNG } = await import('pngjs');
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());

const png = (file: string) => PNG.sync.read(fs.readFileSync(path.resolve(ctx.project.dir, file)));
/** The share of pixels that differ by more than a little. */
function differ(a: string, b: string) {
  const x = png(a),
    y = png(b);
  assert.deepEqual([x.width, x.height], [y.width, y.height]);
  let n = 0;
  for (let k = 0; k < x.data.length; k += 4) if ([0, 1, 2].some((c) => Math.abs(x.data[k + c] - y.data[k + c]) > 12)) n++;
  return n / (x.width * x.height);
}

const FILM = `export default (
  <Composition id="film" width={640} height={360} fps={30} duration={10} background="#101820">
    <Rect id="ground" x={320} y={180} w={640} h={360} fill="#203040" />
    <Rect id="dot" start={4} duration={4} x={[{ at: 0, value: 100 }, { at: 2, value: 540 }]} y={180} w={80} h={80} radius={40} fill="#ff5c8a" />
    <Rect id="bar" start={5} duration={4} x={320} y={300} w={400} h={20} fill="#8fd3ff" />
    <Rect id="top" x={320} y={40} w={200} h={20} fill="#ffffff" />
  </Composition>
);
`;

test('nested elements draw the same frames from a composition of their own, keyframes included', async () => {
  await run('put_composition', { name: 'film', tsx: FILM });
  const times = [4.5, 5.5, 7, 8.5];
  const before = await run('still', { composition: 'film', t: times });
  // the frames show the elements that move, so a frame without them would not pass
  assert.ok(differ(before[0].file, before[2].file) > 0.02);
  await run('nest_elements', { composition: 'film', elements: ['dot', 'bar'], name: 'move' });
  const now = await run('still', { composition: 'film', t: times });
  for (const [k, s] of before.entries()) assert.ok(differ(s.file, now[k].file) < 0.002, `t = ${times[k]}: the frame is the same`);
});
