// A sound in the library is measured (ffprobe), so it sorts by duration with the compositions and videos. Needs
// ffmpeg: part of test:render.
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('a sound is measured and sorts by its length', async () => {
  const media = path.join(ctx.project.dir, 'media');
  fs.mkdirSync(media, { recursive: true });
  for (const d of [0.5, 2])
    assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `sine=d=${d}`, '-y', path.join(media, `beep-${d}.wav`)]).status, 0);
  const rows = (await run('browse', { kind: ['media'], sort: 'duration', order: 'desc' })).items;
  assert.deepEqual(
    rows.map((r: any) => r.name),
    ['media/beep-2.wav', 'media/beep-0.5.wav'],
  );
  assert.ok(Math.abs(rows[1].duration - 0.5) < 0.05);
});
