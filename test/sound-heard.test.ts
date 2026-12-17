// How long each sound of an export is heard (core/sound-track.ts heardFor): to its file's end, along its time map when
// it plays at another speed, and not at all for a video whose file has no sound.
import assert from 'node:assert/strict';
import test from 'node:test';
import { heardFor, reaches, type PlacedSound } from '../core/sound-track.ts';

const sound = (s: Partial<PlacedSound>): PlacedSound => ({ id: 'a', src: 'media/a.wav', at: 0, dur: 10, ...s });

test('a sound at another speed is heard until its map reaches its file’s end', async () => {
  // 6 s of file: at 2× from 1 s in, it runs out 2.5 s later; at half speed, 10 s are 5 s of file
  const got = await heardFor(
    [
      sound({ id: 'plain', in: 1 }),
      sound({
        id: 'fast',
        in: 1,
        map: [
          [0, 1],
          [10, 21],
        ],
      }),
      sound({
        id: 'slow',
        map: [
          [0, 0],
          [10, 5],
        ],
      }),
    ],
    async () => 6,
  );
  assert.deepEqual(
    got.map((s) => [s.id, s.dur]),
    [
      ['plain', 5],
      ['fast', 2.5],
      ['slow', 10],
    ],
  );
});

test('a video whose file has no sound is left out', async () => {
  const got = await heardFor([sound({ video: true })], async (s) => (s.video ? 0 : 6));
  assert.deepEqual(got, []);
});

test('a map that holds still never reaches further into its file', () => {
  assert.equal(
    reaches(
      [
        [0, 2],
        [4, 2],
      ],
      3,
    ),
    Infinity,
  );
});
