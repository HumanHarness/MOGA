import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeFavorites, completions, defaults, favorites, readFavorites } from '../studio/features/feedback-favorites.ts';

test('only explicit favorites cross projects, including after restart and removing the last default', () => {
  const legacy = ['👎', '旧词'];
  const feedback = ['像在呼吸', '👍'];
  const initial = readFavorites(null);
  assert.deepEqual(favorites(initial, legacy), ['👎']);
  assert.deepEqual(favorites(initial), defaults);
  assert.deepEqual(completions(['像在呼吸', '节奏'], feedback, favorites(initial, legacy), legacy), ['像在呼吸', '👍', '节奏', '旧词']);
  const starred = changeFavorites(initial, ['像在呼吸'], true);
  assert.deepEqual(favorites(starred, legacy), ['👎', '像在呼吸']);
  const other = readFavorites(JSON.stringify(starred));
  assert.deepEqual(favorites(other), ['👍', '👎', '像在呼吸']);
  assert.deepEqual(completions(['Colors'], [], favorites(other)), ['Colors']);
  const unstarred = changeFavorites(other, ['像在呼吸', ...defaults], false);
  assert.deepEqual(favorites(readFavorites(JSON.stringify(unstarred))), []);
  assert.deepEqual(completions([], feedback, favorites(unstarred)), ['像在呼吸', '👍']);
  assert.deepEqual(favorites(changeFavorites(unstarred, defaults, true), legacy), defaults);
  assert.deepEqual(legacy, ['👎', '旧词']);
  assert.deepEqual(feedback, ['像在呼吸', '👍']);
});

test('bad local data cannot become an empty favorite list on the next write', () => {
  assert.throws(() => readFavorites('not JSON'));
  assert.throws(() => readFavorites('{"added":["x",20],"hidden":[]}'));
});
