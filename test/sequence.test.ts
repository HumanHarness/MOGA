// Sequences: footage (and nested compositions) cut end to end, each shot with its own sound, trims that ripple, J and L
// cuts, cutaways over a running voice and music ducked under speech.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editShots, layout, readMusic, readShots, type Media } from '../ops/sequence.ts';

const frame = { width: 1920, height: 1080, fps: 30, bpm: 120 };
const files: Record<string, Media> = {
  'a.webm': { duration: 10, audio: true, still: false },
  'b.webm': { duration: 4, audio: false, still: false },
  'c.webp': { audio: false, still: true },
};
const media = (src: string) => ({ media: files[src.replace(/^media\//, '')], ref: `media/${src.replace(/^media\//, '')}` });

test('a sequence lays shots end to end, each clip with its own sound, and a trim ripples the rest', () => {
  const laid = layout(
    [
      { src: 'a.webm', in: 2, dur: 3 },
      { src: 'b.webm', dur: '2b' },
      { src: 'c.webp', dur: 2 },
    ],
    {},
    frame,
    media,
    new Set(),
  );
  const shots = laid.track.elements!.filter((l) => l.type !== 'audio');
  assert.deepEqual(
    shots.map((l) => [l.id, l.start, l.end]),
    [
      ['a', 0, 3],
      ['b', 3, 4],
      ['c', 4, 6],
    ],
  );
  // only the clip with sound gets an audio element, from the same place in the file, with a click-guard fade
  const sound = laid.track.elements!.filter((l) => l.type === 'audio');
  assert.deepEqual(
    sound.map((l) => [l.id, l.start, l.end, l.props?.in]),
    [['a-sound', 0, 3, 2]],
  );
  assert.ok(Number(sound[0].props?.fadeOut) > 0);
  // read back and trim the first: the others move up, nothing is left between them
  const again = editShots(readShots(laid.track), { change: [{ shot: 'a', dur: 2 }] });
  const relaid = layout(again, {}, frame, media, new Set());
  assert.deepEqual(
    relaid.track.elements!.filter((l) => l.type !== 'audio').map((l) => [l.id, l.start, l.end]),
    [
      ['a', 0, 2],
      ['b', 2, 3],
      ['c', 3, 5],
    ],
  );
  assert.equal(relaid.length, 5);
});

test("J and L cuts move a shot's sound, cutaways keep the sound under them, music ducks under speech", () => {
  const laid = layout(
    [
      { id: 'one', src: 'a.webm', in: 0, dur: 4, lag: 1 },
      { id: 'two', src: 'a.webm', in: 5, dur: 4, lead: 0.5 },
    ],
    { overlays: [{ src: 'b.webm', at: 1, dur: 2 }], music: { src: 'c.webp', volume: 0.8, duck: 0.25 } },
    frame,
    (src) => (src === 'c.webp' ? { media: { audio: true, still: false, duration: 30 }, ref: 'media/music.mp3' } : media(src)),
    new Set(),
  );
  const el = (id: string) => laid.track.elements!.find((l) => l.id === id)!;
  assert.deepEqual([el('one-sound').start, el('one-sound').end], [0, 5]);
  assert.deepEqual([el('two-sound').start, el('two-sound').end, el('two-sound').props?.in], [3.5, 8, 4.5]);
  const over = el('cut-over');
  assert.equal(over.elements![0].start, 1);
  assert.ok(!over.elements!.some((l) => l.type === 'audio'), 'a cutaway is silent by default');
  // speech plays throughout: the bed is ducked under all of it, and reads back with its volumes
  assert.ok(laid.music.every((m) => m.props?.volume === 0.25));
  assert.equal(readMusic(laid.music)?.src, 'media/music.mp3');
});

test('a roll moves one cut and nothing else', () => {
  const shots = editShots(
    [
      { id: 'a', src: 'a.webm', in: 0, dur: 3 },
      { id: 'b', src: 'a.webm', in: 5, dur: 3 },
      { id: 'c', src: 'b.webm', dur: 2 },
    ],
    { change: [{ shot: 'a', roll: 0.5 }] },
  );
  assert.deepEqual(
    shots.map((s) => [s.id, s.in, s.dur]),
    [
      ['a', 0, 3.5],
      ['b', 5.5, 2.5],
      ['c', undefined, 2],
    ],
  );
});

test('snap rounds shots to whole beats', () => {
  const laid = layout(
    [
      { src: 'a.webm', dur: 1.3 },
      { src: 'b.webm', dur: 0.4 },
    ],
    { snap: true },
    frame,
    media,
    new Set(),
  );
  assert.deepEqual(
    laid.track.elements!.filter((l) => l.type !== 'audio').map((l) => l.end),
    [1.5, 2],
  );
});

test('a nested composition is cut like a clip: in, dur and ripple, with no sound of its own pulled out', () => {
  const look = (src: string) =>
    src === 'composition:title' ? { media: { duration: 3, audio: false, still: false, composition: 'title' }, ref: 'title' } : media(src);
  const laid = layout(
    [
      { src: 'composition:title', in: 0.5, dur: 2 },
      { src: 'a.webm', dur: 3 },
    ],
    {},
    frame,
    look,
    new Set(),
  );
  const title = laid.track.elements!.find((l) => l.type === 'composition')!;
  assert.deepEqual([title.start, title.end, title.props?.composition, title.props?.in, title.props?.src], [0, 2, 'title', 0.5, undefined]);
  assert.ok(!laid.track.elements!.some((l) => l.id === `${title.id}-sound`));
  // read back as composition:<name>, trimmed: the clip after it moves up
  const shots = editShots(readShots(laid.track), { change: [{ shot: title.id, dur: 1 }] });
  assert.equal(shots[0].src, 'composition:title');
  const again = layout(shots, {}, frame, look, new Set());
  assert.deepEqual(
    again.track.elements!.filter((l) => l.type !== 'audio').map((l) => [l.start, l.end]),
    [
      [0, 1],
      [1, 4],
    ],
  );
});
