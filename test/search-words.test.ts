// The words people editing a video use for one thing are read as one ask, and a run of Chinese as the words in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alternatives, colourWords, joinPhrases, pieces } from '../ops/search-words.ts';

test('a word is read as any word of its group, a run of Chinese as its words, a colour by its hue', () => {
  assert.ok(alternatives('开场').includes('片头') && alternatives('开场').includes('intro'));
  assert.deepEqual(alternatives('卷轴'), ['卷轴']);
  assert.deepEqual(pieces('片头的标志'), ['片头', '标志']);
  assert.deepEqual(pieces('正文颜色'), ['正文', '颜色']);
  assert.deepEqual(pieces('logo'), ['logo']);
  assert.deepEqual(joinPhrases(['screen', 'recording', 'app']), ['screen recording', 'app']);
  assert.ok(colourWords('#d93025').includes('红'));
  assert.ok(colourWords('#0b57d0').includes('blue'));
  assert.ok(colourWords('#1b1b1f').includes('black'));
  assert.deepEqual(colourWords('12px'), []);
});
