// Where each media file stands (media_state): in, still to come, on its way, failed or missing, and whether the
// preview shows it now. A project opened from the web lacks its large media for a while (media-later.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { addLater, laterKey } from '../ops/media-later.ts';
import { downloadGroup } from '../ops/download.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject('sample'));
const dir = ctx.project.dir;
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const by = (all: { path: string }[]): Record<string, any> => Object.fromEntries(all.map((s) => [s.path, s]));

// promo plays a clip, a song and pictures; the clip and the song are taken out as if they had not come yet
const clip = 'media/app.webm',
  song = 'media/music.mp3';
const sizes = Object.fromEntries([clip, song].map((p) => [p, fs.statSync(path.join(dir, p)).size]));
for (const p of [clip, song]) fs.rmSync(path.join(dir, p));
addLater(
  dir,
  [clip, song].map((p) => ({ path: p, size: sizes[p]!, from: { zip: 'http://127.0.0.1:9/x.moga', start: 0, length: 1, method: 0, compressed: 1, crc: 0 } })),
);

test('a composition’s media: in, still to come, and what its preview waits on', async () => {
  const s = by(await run('media_state', { composition: 'promo' }));
  assert.deepEqual(s['media/coffee.webp'], { path: 'media/coffee.webp', kind: 'image', phase: 'ready', size: 78340, preview: 'plays' });
  assert.equal(s[clip].phase, 'coming');
  assert.equal(s[clip].kind, 'video');
  assert.equal(s[clip].preview, 'waits');
  assert.equal(s[clip].size, sizes[clip]);
  assert.equal(s[song].phase, 'coming');
});

test('with nothing named, the files still to come', async () => {
  assert.deepEqual((await run('media_state', {})).map((s: { path: string }) => s.path).sort(), [clip, song]);
});

test('a file on its way says how far it has got, and a failed one says why', async () => {
  const g = downloadGroup(laterKey(clip), 'app.webm', sizes[clip]!, { project: path.resolve(dir) });
  g.add(1000);
  let [c] = await run('media_state', { path: clip });
  assert.equal(c.phase, 'downloading');
  assert.equal(c.received, 1000);
  assert.equal(c.preview, 'waits');
  g.end(new Error('the server went away'));
  [c] = await run('media_state', { path: '/' + clip });
  assert.equal(c.phase, 'failed');
  assert.equal(c.error, 'the server went away');
  assert.equal(c.preview, 'none');
});

test('a file named but neither here nor coming is missing; a format MOGA does not read does not play', async () => {
  const [m] = await run('media_state', { path: 'media/gone.mp4' });
  assert.equal(m.phase, 'missing');
  assert.equal(m.preview, 'none');
  fs.writeFileSync(path.join(dir, 'media', 'notes.xyz'), 'x');
  const [x] = await run('media_state', { path: 'media/notes.xyz' });
  assert.equal(x.phase, 'ready');
  assert.equal(x.preview, 'none');
});
