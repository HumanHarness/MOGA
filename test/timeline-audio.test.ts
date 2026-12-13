// A video's own sound (docs/decisions/timeline.md#own-sound): muted with its clip (set_layers muted), or separated
// (separate_audio) into an audio element of its own at the same times and in, the video muted; on the first free track
// below, else a new one right under it; refused where there is no sound to separate; one undo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import type { Doc, Layer } from '../core/types.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const meta = { width: 96, height: 64, fps: 10, duration: 10 };
const read = (name: string): Doc => JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'compositions', name + '.json'), 'utf8'));
const el = (name: string, id: string) => read(name).elements!.find((e) => e.id === id);
const video = (id: string, track: string | undefined, start: number, end: number, props: Record<string, unknown> = {}): Layer => ({
  id,
  type: 'video',
  ...(track ? { track } : {}),
  start,
  end,
  props: { src: 'media/clip.mp4', in: 2, volume: 0.8, ...props },
});

test('separate_audio in a track composition: a free track below, else a new one under the video; the video muted', async () => {
  await run('put_composition', {
    name: 'tc',
    composition: {
      version: 2,
      meta,
      timeline: 'tracks',
      tracks: [{ id: 'a1' }, { id: 'v1' }, { id: 'v2' }],
      elements: [
        video('shot', 'v1', 1, 4),
        video('top', 'v2', 0, 3),
        video('fast', 'v2', 5, 6, { rate: 2 }),
        { id: 'bgm', type: 'audio', track: 'a1', start: 6, end: 8, props: { src: 'media/m.wav' } },
      ],
    },
  });
  // the rows say which clips can be heard and which are muted
  const clips = async () => (await run('timeline_rows', { composition: 'tc' })).rows.flatMap((r: any) => r.clips);
  assert.equal((await clips()).find((c: any) => c.element === 'shot').sound, true);

  // shot: a1 is free over 1 to 4
  const r = await run('separate_audio', { composition: 'tc', elements: ['shot'] });
  assert.deepEqual(r.added, ['shot-audio']);
  const s = el('tc', 'shot-audio')!;
  assert.deepEqual([s.type, s.track, s.start, s.end, s.props!.in, s.props!.volume, s.props!.src], ['audio', 'a1', 1, 4, 2, 0.8, 'media/clip.mp4']);
  assert.equal(el('tc', 'shot')!.muted, true);
  assert.equal((await clips()).find((c: any) => c.element === 'shot').muted, true);

  // top (0 to 3 on v2): v1 and a1 are taken then, so a new track right under v2
  const t = await run('separate_audio', { composition: 'tc', elements: ['top'] });
  assert.deepEqual(t.tracks, ['a4']);
  assert.deepEqual(
    read('tc').tracks!.map((x) => x.id),
    ['a1', 'v1', 'a4', 'v2'],
  );
  assert.equal(el('tc', 'top-audio')!.track, 'a4');

  await assert.rejects(run('separate_audio', { composition: 'tc', elements: ['shot'] }), /already muted/);
  await assert.rejects(run('separate_audio', { composition: 'tc', elements: ['fast'] }), /rate 2/);
  await assert.rejects(run('separate_audio', { composition: 'tc', elements: ['bgm'] }), /not a video/);

  // one undo puts the sound back in the video
  await run('undo', {});
  assert.equal(el('tc', 'top-audio'), undefined);
  assert.equal(el('tc', 'top')!.muted, undefined);
  assert.deepEqual(
    read('tc').tracks!.map((x) => x.id),
    ['a1', 'v1', 'v2'],
  );
  // muting a clip's own sound is set_layers
  await run('set_layers', { composition: 'tc', elements: ['top'], muted: true });
  assert.equal((await clips()).find((c: any) => c.element === 'top').muted, true);
});

test('separate_audio in a layer composition: a row right below the video', async () => {
  await run('put_composition', {
    name: 'lc',
    composition: { version: 2, meta, elements: [{ id: 'bg', type: 'shape', props: { x: 1 } }, video('v', undefined, 0, 3)] },
  });
  await run('separate_audio', { composition: 'lc', elements: ['v'] });
  assert.deepEqual(
    read('lc').elements!.map((e) => e.id),
    ['bg', 'v-audio', 'v'],
  );
  await assert.rejects(run('separate_audio', { composition: 'lc', elements: ['v'], track: 'a1' }), /track compositions/);
});
