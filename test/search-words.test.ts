// The words people editing a video use for one thing are read as one ask, and a run of Chinese as the words in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alternatives, colourWords, joinPhrases, pieces } from '../ops/search-words.ts';
import { matching, partly } from '../ops/search-index.ts';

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

test('the index follows each change: a changed name is found by its new words only, a removed one not at all', async () => {
  const docs = [
    { key: 'a', fields: ['先把水烧到九十二度'] },
    { key: 'b', fields: ['磨豆子'] },
    { key: 'c', fields: ['opening title'] },
  ];
  assert.deepEqual([...(await matching('t', docs, [['水烧到']]))], ['a']);
  const later = [{ key: 'a', fields: ['倒进滤杯'] }, docs[1]!];
  assert.deepEqual([...(await matching('t', later, [['水烧到']]))], []);
  assert.deepEqual([...(await matching('t', later, [['滤杯']]))], ['a']);
  assert.deepEqual([...(await matching('t', later, [['opening']]))], []);
  // by pinyin, and in part, from the same rows
  assert.deepEqual([...(await matching('t', later, [['modouzi']]))], ['b']);
  assert.deepEqual([...(await partly('t', later, [[['滤杯'], ['opening']]]))], [['a', 0.5]]);
});

test('a source whose stamp stays is passed over unread; a changed one is found by its new words, a gone one not at all', async () => {
  let reads = 0;
  const source = (name: string, stamp: string, text: string) => ({
    source: name,
    stamp,
    docs: () => {
      reads++;
      return [{ key: `${name}@1`, fields: [text] }];
    },
  });
  const a = source('a', '1', '水温到九十二度');
  assert.deepEqual([...(await matching('src', [], [['九十二度']], [a, source('b', '1', '倒进滤杯')]))], ['a@1']);
  reads = 0;
  // unchanged: not read again; a one- or two-character word is found as well as a longer one
  assert.deepEqual([...(await matching('src', [], [['滤杯']], [a, source('b', '1', '倒进滤杯')]))], ['b@1']);
  assert.deepEqual([...(await matching('src', [], [['度']], [a, source('b', '1', '倒进滤杯')]))], ['a@1']);
  assert.equal(reads, 0);
  // without sources, the ones indexed stay; with them, a changed one is read again and a gone one is not found
  assert.deepEqual([...(await matching('src', [], [['滤杯']]))], ['b@1']);
  assert.deepEqual([...(await matching('src', [], [['滤杯']], [source('a', '2', '先把水烧开')]))], []);
  assert.deepEqual([...(await matching('src', [], [['烧开']], [source('a', '2', '先把水烧开')]))], ['a@1']);
  assert.deepEqual([...(await matching('src', [], [['九十二度']], [source('a', '2', '先把水烧开')]))], []);
});
