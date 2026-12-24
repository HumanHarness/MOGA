// A track matte (`matte={ref(…)}`, issue #2548) as the timeline and the preview's picks see it: the copy drawn as the
// matte is no row and no element of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { tmpProject } from './helpers.ts';

test('a matted layer is one row under its own id, and its matte is one row', async () => {
  const dir = tmpProject('components');
  const film = (matte: string) => `export default (
  <Composition id="film" width={640} height={360} fps={30} duration={4}>
    <Rect id="words" w={200} h={100} x={320} y={180} fill="#ffffff" off />
    <Rect id="photo" w={400} h={300} x={320} y={180} fill="#ff0000" start={1} duration={2} ${matte} />
  </Composition>
);
`;
  const file = path.join(dir, 'compositions/film.tsx');
  const read = async (matte: string) => {
    fs.writeFileSync(file, film(matte));
    const ctx = createContext(dir);
    const run = (name: string, input: object) => registry.run(name, { composition: 'film', ...input }, ctx) as Promise<any>;
    return { rows: (await run('timeline', {})).tracks, at: (await run('elements_at', { t: 2 })).elements };
  };
  const [plain, matted] = [await read(''), await read('matte={ref("words")}')];
  assert.deepEqual(matted, plain);
  assert.deepEqual(
    matted.at.map((e: { element: string }) => e.element),
    ['photo'],
  );
});
