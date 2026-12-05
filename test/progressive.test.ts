// What the preview prepares first (runtime/progressive.ts): the elements on screen around the playhead, a nested
// composition only where it shows, and each glyph of each face asked for once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../core/core.ts';
import { layersAround, stageFonts, wordsOf } from '../runtime/progressive.ts';

const text = (id: string, words: string, start: number, end: number) => ({ id, type: 'text', start, end, props: { text: words, x: 0, y: 0 } });
const nested = (id: string, composition: string, start: number, props: object = {}) => ({
  id,
  type: 'composition',
  start,
  end: 20,
  props: { composition, x: 160, y: 90, w: 320, h: 180, ...props },
});
// "n" lasts 6 s: words in its first second, others in its last
const n = {
  version: 1,
  meta: { width: 320, height: 180, fps: 30, duration: 6 },
  scenes: [{ id: 'n', start: 0, end: 6, layers: [text('early', 'Früh', 0, 1), text('late', 'Spät', 5, 6)] }],
};
const film = (els: object[]) =>
  compile(
    {
      version: 1,
      meta: { width: 320, height: 180, fps: 30, duration: 20 },
      scenes: [{ id: 'main', start: 0, end: 20, layers: els }],
      precomps: { n },
    } as never,
    {},
  );
const ids = (C: ReturnType<typeof film>, t: number) =>
  layersAround(C, t)
    .map((l) => l.id)
    .sort();

test('the elements around the playhead, and those of the stretch a nested composition shows then', () => {
  const C = film([text('opening', 'Hello', 0, 3), text('closing', 'Bye', 15, 20), nested('shown', 'n', 9)]);
  // at 1 s: the opening words; "n" starts at 9
  assert.deepEqual(ids(C, 1), ['opening']);
  // at 10 s: "n" is 1 s into its own time, so its early words, not its late ones
  assert.deepEqual(ids(C, 10), ['early', 'shown']);
  assert.deepEqual(ids(C, 18), ['closing']);
});

test('a nested composition past its end, or faded out, loads nothing first', () => {
  // over at 6 s of its own time, though its element lasts to the end of the film
  assert.deepEqual(ids(film([nested('over', 'n', 0)]), 12), []);
  assert.deepEqual(ids(film([nested('hidden', 'n', 9, { opacity: 0 })]), 10), []);
  // held on its last frame, it shows its late words for good
  assert.deepEqual(ids(film([nested('held', 'n', 0, { hold: true })]), 12), ['held', 'late']);
  assert.equal(wordsOf(layersAround(film([nested('held', 'n', 0, { hold: true })]), 12)).includes('Spät'), true);
});

test('a face that has every character is not asked again; new words are', async () => {
  const asked: string[] = [];
  const fonts = stageFonts(async (face, text) => (asked.push(`${face.split(' ').slice(2).join(' ')}:${text}`), [face]));
  const C = film([text('a', 'Hello', 0, 3)]);
  await fonts([C], layersAround(C, 1));
  const first = asked.length;
  assert.ok(first > 0);
  await fonts([C], layersAround(C, 1));
  assert.equal(asked.length, first, 'nothing asked again');
  const D = film([text('a', 'Hello there', 0, 3)]);
  await fonts([D], layersAround(D, 1));
  assert.equal(asked.length, 2 * first, 'every face asked again for the new words');
});

test('a face with nothing for the text yet is asked again', async () => {
  let have = false;
  const asked: string[] = [];
  const fonts = stageFonts(async (face, text) => (asked.push(text), have ? [face] : []));
  const C = film([text('a', 'xy', 0, 3)]);
  await fonts([C], layersAround(C, 1));
  const n = asked.length;
  have = true;
  await fonts([C], layersAround(C, 1));
  assert.equal(asked.length, 2 * n);
  await fonts([C], layersAround(C, 1));
  assert.equal(asked.length, 2 * n, 'now kept');
});
