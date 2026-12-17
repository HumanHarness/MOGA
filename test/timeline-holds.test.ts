// Where a video clip holds a frame on the timeline (ops/registry/tsx-read.ts holdsOf, docs/decisions/media.md#freeze):
// past the end of its file, from where the file ends at its speed and offset, and all of a clip at speed 0. Needs ffprobe
// to read the file's length, so it runs with the render tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { tsxTimelineRows } from '../ops/registry/tsx-read.ts';
import { tmpProject } from './helpers.ts';

test('a clip past the end of its file, and one at speed 0, hold a frame on the timeline', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  const r = spawnSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=d=2:s=160x90:r=25',
    '-pix_fmt',
    'yuv420p',
    path.join(dir, 'media/two.mp4'),
  ]);
  assert.equal(r.status, 0, String(r.stderr));
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'compositions/film.tsx'),
    `export default (
  <Composition id="film" width={320} height={180} fps={25} duration={10}>
    <Group id="long@time" start={1} duration={4}>
      <Video id="long" src="media/two.mp4" offset={0.5} />
    </Group>
    <Group id="fast@time" start={1} duration={2}>
      <Video id="fast" src="media/two.mp4" speed={2} />
    </Group>
    <Group id="held@time" start={6} duration={2}>
      <Video id="held" src="media/two.mp4" offset={1} speed={0} />
    </Group>
  </Composition>
);
`,
  );
  const rows = await tsxTimelineRows(createContext(dir), 'compositions/film.tsx');
  const holds = (id: string) => rows.rows.find((x) => x.id === id)!.clips[0]!.holds;
  // 1.5 s of file left from 0.5 s in: it ends at 2.5 s, held to 5 s
  assert.deepEqual(holds('long@time/long'), [{ start: 2.5, end: 5 }]);
  // at 2× its 2 s of file last 1 s, held for the second after
  assert.deepEqual(holds('fast@time/fast'), [{ start: 2, end: 3 }]);
  assert.deepEqual(holds('held@time/held'), [{ start: 6, end: 8 }]);
});
