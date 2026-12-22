// set_track (docs/decisions/timeline.md §5, §7.12): a track composition's track header switches are in the composition
// and act on what is drawn and heard, renders as the preview: off and solo leave out what is on a track, muted its
// sound; locked refuses the timeline operations; sync false keeps a track out of a ripple; a name is one track's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import * as history from '../ops/history.ts';
import { MG } from '../ops/project.ts';
import type { Doc, Layer } from '../core/types.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const meta = { width: 96, height: 64, fps: 10, duration: 10 };
const read = (name: string): Doc => JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'compositions', name + '.json'), 'utf8'));
const track = (name: string, id: string) => read(name).tracks!.find((t) => t.id === id)!;
const clip = (id: string, track: string, start: number, end: number, more: Partial<Layer> = {}): Layer => ({
  id,
  type: 'shape',
  track,
  start,
  end,
  props: { x: 1 },
  ...more,
});
const put = () =>
  run('put_composition', {
    name: 'tr',
    composition: {
      version: 2,
      meta,
      timeline: 'tracks',
      tracks: [{ id: 'v1' }, { id: 'v2' }, { id: 'a1' }],
      elements: [clip('a', 'v1', 0, 4), clip('b', 'v2', 0, 4), clip('c', 'v2', 5, 6), clip('s', 'a1', 0, 5, { type: 'audio', props: { src: 'media/x.wav' } })],
    },
  });
const drawn = () => {
  const c = MG.compile(read('tr'), {});
  return c.groups.flatMap((g) => g.layers.filter((l) => MG.layerLive(l, g, 1)).map((l) => l.id));
};

test('set_track: off and solo leave out what is on a track, muted its sound; a switch at its default is taken out', async () => {
  await put();
  assert.deepEqual(drawn(), ['a', 'b']);
  await run('set_track', { composition: 'tr', tracks: ['v2'], off: true });
  assert.equal(track('tr', 'v2').off, true);
  assert.deepEqual(drawn(), ['a'], 'off: nothing on it drawn');
  // the elements on it keep their own switches: the track's are read by compile
  assert.equal(read('tr').elements!.find((e) => e.id === 'b')!.off, undefined);
  await run('set_track', { composition: 'tr', tracks: ['v2'], off: false });
  assert.equal('off' in track('tr', 'v2'), false);

  await run('set_track', { composition: 'tr', tracks: ['v1'], solo: true });
  assert.deepEqual(drawn(), ['a'], 'solo: only what is on the solo tracks');
  assert.equal(MG.compile(read('tr'), {}).meta.sounds, undefined, 'solo: the sound on a track not solo is not heard');
  await run('set_track', { composition: 'tr', tracks: ['v1'], solo: false });

  assert.equal(MG.compile(read('tr'), {}).meta.sounds?.length, 1);
  await run('set_track', { composition: 'tr', tracks: ['a1'], muted: true });
  assert.equal(MG.compile(read('tr'), {}).meta.sounds, undefined, 'muted: not heard');
  assert.deepEqual(drawn(), ['a', 'b']);
  // one undo puts a switch back
  await run('undo', {});
  assert.equal(MG.compile(read('tr'), {}).meta.sounds?.length, 1);
});

test('set_track: several at once (a drag down a column); locked refuses an edit; sync false is kept out of a ripple; a name', async () => {
  await put();
  await run('set_track', { composition: 'tr', tracks: ['v1', 'v2'], locked: true });
  assert.equal(track('tr', 'v1').locked, true);
  assert.equal(track('tr', 'v2').locked, true);
  await assert.rejects(run('trim_elements', { composition: 'tr', elements: ['a'], edge: 'tail', by: -1 }), /locked/);
  await run('set_track', { composition: 'tr', tracks: ['v1', 'v2'], locked: false });

  await run('set_track', { composition: 'tr', tracks: ['v2'], sync: false });
  assert.equal(track('tr', 'v2').sync, false);
  await run('delete_elements', { composition: 'tr', elements: ['a'], ripple: true });
  assert.equal(read('tr').elements!.find((e) => e.id === 'c')!.start, 5, 'a track that does not sync stays');
  await run('set_track', { composition: 'tr', tracks: ['v2'], sync: true });
  assert.equal('sync' in track('tr', 'v2'), false);

  await run('set_track', { composition: 'tr', tracks: ['v1'], name: '  主  轨 ' });
  assert.equal(track('tr', 'v1').name, '主 轨');
  await run('set_track', { composition: 'tr', tracks: ['v1'], name: '' });
  assert.equal('name' in track('tr', 'v1'), false);
  const rows = await run('timeline_rows', { composition: 'tr' });
  await run('set_track', { composition: 'tr', tracks: ['v1'], solo: true, base: rows.version });
  assert.equal(rows.rows.length, 3);
  assert.equal((await run('timeline_rows', { composition: 'tr' })).rows[2].solo, true);
});

test('set_track refuses a layer composition, a track it does not have, a name for several, and nothing to set', async () => {
  await put();
  await assert.rejects(run('set_track', { composition: 'tr', tracks: ['v9'], off: true }), /no track "v9"/);
  await assert.rejects(run('set_track', { composition: 'tr', tracks: ['v1', 'v2'], name: 'x' }), /one track at a time/);
  await assert.rejects(run('set_track', { composition: 'tr', tracks: ['v1'] }), /give a switch/);
  await run('put_composition', { name: 'flat', composition: { version: 2, meta, elements: [{ id: 'x', type: 'shape', props: {} }] } });
  await assert.rejects(run('set_track', { composition: 'flat', tracks: ['v1'], off: true }), /track compositions/);
  assert.ok(history.head(ctx.project));
});

test('add_track, move_track, delete_track: the track list, what is on a track goes with it, one undo each', async () => {
  await put();
  const order = () => read('tr').tracks!.map((t) => t.id);
  const added = await run('add_track', { composition: 'tr', at: 1, name: '  字幕  ' });
  assert.equal(added.track, 'v4');
  assert.deepEqual(order(), ['v1', 'v4', 'v2', 'a1']);
  assert.equal(track('tr', 'v4').name, '字幕');
  assert.equal((await run('add_track', { composition: 'tr' })).track, 'v5', 'on top by default, with an id not taken');
  assert.deepEqual(order(), ['v1', 'v4', 'v2', 'a1', 'v5']);
  await assert.rejects(run('add_track', { composition: 'tr', at: 9 }), /past the top/);

  await run('move_track', { composition: 'tr', track: 'v2', to: 0 });
  assert.deepEqual(order(), ['v2', 'v1', 'v4', 'a1', 'v5']);
  assert.deepEqual(drawn(), ['b', 'a'], 'a lower track draws first: b now under a');
  await assert.rejects(run('move_track', { composition: 'tr', track: 'v2', to: 5 }), /past the top/);
  await assert.rejects(run('move_track', { composition: 'tr', track: 'zz', to: 0 }), /no track "zz"/);

  await run('set_track', { composition: 'tr', tracks: ['v2'], locked: true });
  await assert.rejects(run('delete_track', { composition: 'tr', track: 'v2' }), /locked/);
  await run('set_track', { composition: 'tr', tracks: ['v2'], locked: false });
  const gone = await run('delete_track', { composition: 'tr', track: 'v2' });
  assert.deepEqual(gone.removed, ['b', 'c']);
  assert.deepEqual(order(), ['v1', 'v4', 'a1', 'v5']);
  assert.deepEqual(
    read('tr').elements!.map((e) => e.id),
    ['a', 's'],
  );
  await run('undo', {});
  assert.deepEqual(order(), ['v2', 'v1', 'v4', 'a1', 'v5'], 'one undo brings the track and what was on it back');
  assert.deepEqual(
    read('tr')
      .elements!.map((e) => e.id)
      .sort(),
    ['a', 'b', 'c', 's'],
  );

  await run('put_composition', { name: 'one', composition: { version: 2, meta, timeline: 'tracks', tracks: [{ id: 'v1' }], elements: [] } });
  await assert.rejects(run('delete_track', { composition: 'one', track: 'v1' }), /last/);
  await run('put_composition', { name: 'lay', composition: { version: 2, meta, elements: [] } });
  await assert.rejects(run('add_track', { composition: 'lay' }), /track compositions/);
});

test('new_track on a JSON track composition: a move and an add each make the track at that place in the same change (issue 2166)', async () => {
  await put();
  const moved = await run('move_elements', { composition: 'tr', elements: ['c'], by: 0, new_track: 1 });
  assert.deepEqual(moved.tracks, ['v4']);
  assert.deepEqual(
    read('tr').tracks!.map((t) => t.id),
    ['v1', 'v4', 'v2', 'a1'],
  );
  assert.equal(read('tr').elements!.find((e) => e.id === 'c')!.track, 'v4');
  const added = await run('add_elements', { composition: 'tr', items: [{ kind: 'shape' }, { kind: 'text' }], start: 1, layout: 'stack', new_track: 4 });
  assert.equal(added.tracks.length, 2);
  assert.deepEqual(
    read('tr')
      .tracks!.slice(4)
      .map((t) => t.id),
    added.tracks,
  );
  await assert.rejects(run('move_elements', { composition: 'tr', elements: ['a'], by: 0, new_track: 1, track: 'v2' }), /one of them/);
  await assert.rejects(run('move_elements', { composition: 'tr', elements: ['a'], by: 0, new_track: 1, ripple: true }), /TSX/);
});
