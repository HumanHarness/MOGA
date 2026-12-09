// A video element's own sound (its original sound, as an editor's clip has): compiled onto the sound track beside the
// audio elements, from where the clip starts playing for as long as the element shows, at its volume or keyframed
// volume; none when muted, at volume 0, or playing at another speed. The timeline draws it with its video, and the
// params panel tunes it (volume, muted). Fast: compile only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../core/core.ts';
import { gainAt } from '../core/types.ts';
import { paramsOf } from '../core/params.ts';
import { soundTracks } from '../ops/sound-tracks.ts';

const meta = { width: 320, height: 180, fps: 30, theme: 'light', duration: 6 };
const clip = (id: string, extra: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => ({
  id,
  type: 'video',
  props: { src: `/media/${id}.mp4`, x: 160, y: 90, w: 320, h: 180, ...props },
  ...extra,
});
const sounds = (elements: unknown[]) => compile({ version: 2, meta, elements } as never, {}).meta.sounds ?? [];

test("a video element's own sound plays from where its clip plays, for as long as it shows", () => {
  const [a, b] = sounds([
    clip('a', { start: 1, end: 3 }, { in: 2 }),
    // props.start: the clip holds its first frame 0.5 s into the element, then plays; its sound starts with it
    clip('b', { start: 2 }, { start: 0.5, volume: 0.4, fadeIn: 0.2 }),
  ]);
  assert.deepEqual(a, { src: '/media/a.mp4', id: 'a', video: true, at: 1, in: 2, dur: 2 });
  assert.deepEqual(b, { src: '/media/b.mp4', id: 'b', video: true, at: 2.5, in: 0, dur: 3.5, volume: 0.4, fadeIn: 0.2 });
});

test("it mixes with the audio elements, and inside a group it keeps the group's clock", () => {
  const list = sounds([
    { id: 'bgm', type: 'audio', props: { src: '/media/bgm.mp3', volume: 0.3 } },
    { id: 'shot', type: 'composition', start: 2, end: 5, elements: [clip('c', { start: 0.5 })] },
    { id: 'whoosh', type: 'audio', start: 2, props: { src: '/media/whoosh.wav' } },
  ]);
  assert.deepEqual(
    list.map((s) => [s.id, s.at, s.dur, !!s.video]),
    [
      ['bgm', 0, 6, false],
      ['c', 2.5, 2.5, true],
      ['whoosh', 2, 4, false],
    ],
  );
});

test('none when muted, at volume 0, or playing at another speed', () => {
  const ease = 'linear';
  const list = sounds([
    clip('muted', {}, { muted: true }),
    clip('zero', {}, { volume: 0 }),
    clip('fast', {}, { rate: 2 }),
    // in keyframed linearly fast-forwards the clip: its sound would fall behind the picture
    clip('skim', { anim: [{ prop: 'in', from: 0, to: 10, at: 0, dur: 2, ease }] }),
    clip('heard', {}, { rate: 1 }),
  ]);
  assert.deepEqual(
    list.map((s) => s.id),
    ['heard'],
  );
});

test('a keyframed volume is its level curve, counted from where its sound starts', () => {
  const [s] = sounds([clip('duck', { start: 1, anim: [{ prop: 'volume', from: 1, to: 0.2, at: 1, dur: 1, ease: 'linear' }] }, { start: 0.5 })]);
  assert.equal(s!.volume, undefined);
  // the element's keyframes run 1–2 s from its start; its sound starts 0.5 s in, so they run 0.5–1.5 s from the sound's
  assert.ok(Math.abs(gainAt(s!, 0.4) - 1) < 1e-3);
  assert.ok(Math.abs(gainAt(s!, 1) - 0.6) < 0.02, `halfway: ${gainAt(s!, 1)}`);
  assert.ok(Math.abs(gainAt(s!, 2) - 0.2) < 1e-3);
});

test('the timeline draws it with its video, not as a track of its own', () => {
  const c = compile({ version: 2, meta, elements: [clip('v'), { id: 'bgm', type: 'audio', props: { src: '/media/bgm.mp3' } }] } as never, {});
  assert.deepEqual(
    soundTracks(c).map((t) => t.track),
    ['bgm'],
  );
});

test("a video's params are its sound: volume (keyframed) and muted", () => {
  assert.deepEqual(
    paramsOf('video', { volume: 0.5 }).map((p) => [p.name, p.type, p.value, p.keyable]),
    [
      ['volume', 'number', 0.5, true],
      ['muted', 'boolean', false, false],
    ],
  );
  assert.equal(paramsOf('video', {})[0]!.value, 1);
});

test('an audio element that repeats a video in step with it is flagged: it would be heard twice', async () => {
  const { lintDoc } = await import('../core/lint.ts');
  const c = compile(
    {
      version: 2,
      meta,
      elements: [
        clip('talk', { start: 1 }, { in: 2 }),
        // as one had to add it before: the same file, from the same moment of it
        { id: 'talk-sound', type: 'audio', start: 1, props: { src: '/media/talk.mp4', in: 2 } },
        // the same file elsewhere in it is another use, not a repeat
        { id: 'later', type: 'audio', start: 1, props: { src: '/media/talk.mp4', in: 4 } },
      ],
    } as never,
    {},
  );
  assert.deepEqual(
    lintDoc(c, { flight: false })
      .filter((i) => i.rule === 'sound/twice')
      .map((i) => i.layer),
    ['talk-sound'],
  );
});
