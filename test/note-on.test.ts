// A comment can be on any library item, not only a composition: a video, a picture, a sound, an asset, a skill. It is
// listed, read in the inbox, answered and closed the same way, on its own clock and in its own pixels (ops/note-on.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';

const which = (cmd: string) => !spawnSync(cmd, ['-version'], { stdio: 'ignore' }).error;

const ctx = createContext(jsonProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
fs.mkdirSync(path.join(ctx.project.dir, 'media'), { recursive: true });
fs.writeFileSync(path.join(ctx.project.dir, 'media', 'logo.png'), Buffer.from('89504e470d0a1a0a', 'hex'));

test('a comment on a picture keeps its region and is listed on it, apart from the compositions', async () => {
  const n = await run('add_note', { on: 'media:media/logo.png', text: '左上角的字糊了', region: { x: 0, y: 0, w: 40, h: 20 } });
  assert.equal(n.on, 'media:media/logo.png');
  assert.deepEqual(n.region, { x: 0, y: 0, w: 40, h: 20 });
  const mine = await run('list_notes', { on: 'media:media/logo.png' });
  assert.deepEqual(
    mine.map((x: any) => x.id),
    [n.id],
  );
  assert.ok(!(await run('list_notes', { composition: 'teaser' })).some((x: any) => x.id === n.id), 'not on a composition');
  assert.ok(
    (await run('list_notes', {})).some((x: any) => x.id === n.id && x.on === 'media:media/logo.png'),
    'every note includes it',
  );
});

test('an agent reads a comment on a sound in its inbox, answers it and closes it', async () => {
  fs.writeFileSync(path.join(ctx.project.dir, 'media', 'beat.mp3'), 'x');
  const n = await run('add_note', { on: 'media:media/beat.mp3', t: 3, to: 5.5, text: '这一段鼓点太吵' });
  const agent = { ...createContext(ctx.project.dir), surface: 'mcp' as const, client: 'claude-code' };
  const box: any = await registry.run('inbox', {}, agent);
  const seen = box.notes.find((x: any) => x.id === n.id);
  assert.equal(seen.on, 'media:media/beat.mp3');
  assert.equal(seen.t, 3);
  assert.equal(seen.to, 5.5);
  await registry.run('note', { on: 'media:media/beat.mp3', id: n.id, text: '换成了轻一点的' }, agent);
  await registry.run('note', { on: 'media:media/beat.mp3', id: n.id, text: '音量降了 6 dB', resolve: true }, agent);
  const [after] = await run('list_notes', { on: 'media:media/beat.mp3' });
  assert.equal(after.status, 'resolved');
  assert.equal(after.review, 'waiting');
  await run('review_note', { on: 'media:media/beat.mp3', id: n.id, verdict: 'accepted' });
  assert.equal((await run('list_notes', { on: 'media:media/beat.mp3' }))[0].review, 'accepted');
});

test("an asset's comments come with its timeline, as a composition's do", async () => {
  const n = await run('add_note', { on: 'asset:title', t: 0.4, text: '标题进来太快' });
  const tl = await run('timeline', { asset: 'title' });
  assert.ok(tl.notes.some((x: any) => x.id === n.id && x.t === 0.4));
});

test('a comment on something not in the project, or on two things, is refused', async () => {
  await assert.rejects(run('add_note', { on: 'media:media/nope.png', text: 'x' }), /not in the project/);
  await assert.rejects(run('add_note', { on: 'media:../outside.png', text: 'x' }), /not in the project/);
  await assert.rejects(run('add_note', { on: 'picture:logo', text: 'x' }), /kind:name/);
  await assert.rejects(run('add_note', { composition: 'teaser', on: 'asset:title', t: 1, text: 'x' }), /not both/);
  await assert.rejects(run('add_note', { on: 'asset:title', element: 'a', text: 'x' }), /no element/);
});

test('a skill or a rule is commented on whole', async () => {
  const n = await run('add_note', { on: 'skill:storyboard', text: '这个技能该先问时长' });
  assert.equal(n.t, 0);
  assert.equal(n.to, undefined);
  await run('set_note_status', { on: 'skill:storyboard', id: n.id, status: 'resolved' });
  assert.equal((await run('list_notes', { on: 'skill:storyboard' }))[0].status, 'resolved');
});

test("a sound's timeline is its length on its own clock, with the comments on it", async (t) => {
  if (!which('ffmpeg')) return t.skip('no ffmpeg');
  const f = path.join(ctx.project.dir, 'media', 'tone.wav');
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', f]);
  const n = await run('add_note', { on: 'media:media/tone.wav', t: 0.5, to: 1, text: '这里太尖' });
  const tl = await run('timeline', { media: 'media/tone.wav' });
  assert.equal(tl.media, 'media/tone.wav');
  assert.ok(Math.abs(tl.duration - 2) < 0.1, `about two seconds, got ${tl.duration}`);
  assert.equal(tl.tracks[0].type, 'audio');
  assert.deepEqual(
    tl.notes.map((x: any) => x.id),
    [n.id],
  );
  await assert.rejects(run('timeline', { media: '../outside.mp3' }), /not under media/);
});
