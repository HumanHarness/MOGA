// The words people editing a video use for one thing are read as one ask, and a run of Chinese as the words in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { alternatives, colourWords, joinPhrases, pieces } from '../ops/search-words.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME ??= fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));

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

test("search finds what a person asks for in their own words, the library's things first", async () => {
  const ctx = createContext(tmpProject('sample'));
  const run = (n: string, i: Record<string, unknown>) => registry.run(n, i, ctx) as Promise<any>;
  await run('put_token', { ref: '{brand.primary}', type: 'color', value: '#d93025', name: '品牌主色' });
  await run('add_note', { composition: 'x-wipe', t: 0.3, text: '转场的颜色和品牌色不一致' });
  const first = async (q: string) => ((await run('search', { q })) as { ref: string }[])[0]?.ref;
  // a word of its group: 开场 is 片头 is intro
  assert.match(String(await first('开场')), /^composition:el-(logo-charge|reel-intro)$/);
  // a run of Chinese read as its words, when nothing holds it whole
  assert.equal(await first('片头的标志'), 'composition:el-logo-charge');
  // a colour by its hue, and by its value though # starts a tag
  assert.equal(await first('红色'), 'token:brand.primary');
  assert.equal(await first('#d93025'), 'token:brand.primary');
  // the composition named 转场 before a note that mentions it
  assert.match(String(await first('转场')), /^composition:x-(wipe|rise)$/);
});
