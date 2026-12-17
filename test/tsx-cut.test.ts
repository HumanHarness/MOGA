// An agent cutting a talking-head video on a track composition (issue 1865): the track view and cut (many stretches of a
// clip's source in one step; find_silence, which finds them, is in tsx-silence.test.ts). The video's sound is separated
// onto a track that syncs (voice), titles do not sync and music is locked. After every cut no two clips of a track
// overlap (I5), titles and music are where they were (I6, I7), and a refused cut leaves the file as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { project, SOURCE } from './tsx-cut-project.ts';

test('track_view: a line a clip with the stretch of its file it plays, the gaps, and each track with its switches', async () => {
  const p = project();
  const { view } = (await p.run('track_view', {})) as { view: string };
  const lines = view.split('\n');
  assert.ok(lines.includes('files: s1 media/talk.mp4'), view);
  assert.ok(
    lines.some((l) => /^ {2}0-6 talk Video s1 0-6 muted$/.test(l)),
    view,
  );
  assert.ok(
    lines.some((l) => /^ {2}gap 0-7$/.test(l)),
    'the stretch before the title is a gap',
  );
  assert.ok(
    lines.some((l) => l.includes('t1 Text "Hello there"')),
    view,
  );
  assert.ok(lines.includes('track 4 music locked nosync'), view);
  // part of it: what plays after 6.5 s on the main track
  const part = ((await p.run('track_view', { track: 'main', from: 6.5 })) as { view: string }).view;
  assert.ok(part.includes(' b Video') && !part.includes(' talk Video') && !part.includes('music'), part);
});

test("cut: many stretches of a clip's source at once, its separated sound with it, and the gaps closed", async () => {
  const p = project();
  const was = p.where();
  const r = await p.run('cut', {
    clip: 'talk',
    ranges: [
      { from: 3.5, to: 4 },
      { from: 1, to: 2 },
    ],
  });
  const now = p.where();
  assert.deepEqual(r.parts, ['talk', 'talk-2', 'talk-3'], 'the parts left are named in the order they play');
  assert.deepEqual(p.order('main'), ['talk', 'talk-2', 'talk-3', 'b']);
  assert.equal(r.seconds, 1.5);
  // the sound on the track that syncs is cut at the same times
  assert.deepEqual(
    p.order('voice').map((id) => now[id]!.slice(1)),
    p
      .order('main')
      .slice(0, 3)
      .map((id) => now[id]!.slice(1)),
  );
  // what came after moved earlier by what was taken out; what does not sync and what is locked stayed
  assert.equal(now.b![1], was.b![1] - 1.5);
  assert.deepEqual(now.t1, was.t1);
  assert.deepEqual(now.m, was.m);
  // the parts play the source on either side of each stretch
  const { view } = (await p.run('track_view', { track: 'main' })) as { view: string };
  assert.ok(view.includes('talk Video s1 0-1') && view.includes('talk-2 Video s1 2-3.5') && view.includes('talk-3 Video s1 4-6'), view);
  // one change: one undo puts it back
  await registry.run('undo', {}, p.ctx);
  assert.equal(p.read(), SOURCE);
});

test('cut: ranges that touch or overlap are one stretch, one that runs past the clip stops at its edge, one outside it is skipped', async () => {
  const p = project();
  const r = await p.run('cut', {
    clip: 'talk',
    ranges: [
      { from: 1, to: 2 },
      { from: 2, to: 2.5 },
      { from: 2.2, to: 3 },
      { from: 5, to: 9 },
      { from: 20, to: 30 },
    ],
  });
  assert.deepEqual(r.cut, [
    [1, 3],
    [5, 6],
  ]);
  assert.equal(r.skipped.length, 1);
  assert.ok(r.skipped[0].startsWith('range 5'), r.skipped[0]);
  assert.deepEqual(r.parts, ['talk', 'talk-2']);
  // only outside: nothing to cut, and it says what the clip plays
  await p.refused({ clip: 'b', ranges: [{ from: 10, to: 11 }] }, /none of the ranges is in what `b` plays: 3 to 5 s of media\/talk\.mp4/);
  await p.refused({ clip: 'b', ranges: [{ from: 1, to: 1 }] }, /range 1 .* is not a stretch of time/);
});

test('cut: refused on a locked track, and where its ripple would change one; without ripple only the clip is cut', async () => {
  const p = project();
  await p.refused({ clip: 'm', ranges: [{ from: 1, to: 2 }] }, /`m` is on track 4 \(`music`\), which is locked/);
  await p.run('set_track', { tracks: ['voice'], locked: true });
  await p.refused({ clip: 'talk', ranges: [{ from: 1, to: 2 }] }, /locked/);
  const was = p.where();
  const r = await p.run('cut', { clip: 'talk', ranges: [{ from: 1, to: 2 }], ripple: false });
  const now = p.where();
  assert.deepEqual(r.parts, ['talk', 'talk-2']);
  assert.equal(r.moved, 0);
  assert.deepEqual([now.talk![2], now['talk-2']![1]], [1, 2], 'the gap stays');
  assert.deepEqual([now.b, now.say], [was.b, was.say]);
  await p.refused({ clip: 't1', ranges: [{ from: 0, to: 1 }] }, /a Text, which plays no file/);
});
