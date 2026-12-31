// An element taken out of a circled region leaves the region: it stays drawn and among what the words are about
// (feedback.ts toggleLayer, docs/decisions/studio.md#selection-model), until its own ✕ takes it out.
import { expect, test } from 'nsh/test';
import { open } from './studio';
import { quiet } from './place';
import { openWords } from './words';

test('taking an element out of a circled region keeps the region', async () => {
  const app = await open('./region-kept-entry.tsx', {
    width: 1440,
    height: 900,
    locale: 'zh-CN',
    storage: { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }) },
  });
  await app.staged({ timeout: 20000 });
  await quiet(app);
  await app.film('teaser');
  await app.settled();
  await app.clear('id:clock');
  await app.type('id:clock', '1');
  await app.submit('id:clock');
  await app.keyboard.press('f6');
  await openWords(app);
  await app.waitFor('id:picked-region', { timeout: 5000 });
  const region = app.layout('id:picked-region');
  await app.press('id:toolbar-selected-team');
  await app.waitUntil(() => !app.shows('id:toolbar-selected-team'), { timeout: 5000 });
  expect(app.shows('id:toolbar-selected-intro')).toBe(true);
  expect(app.layout('id:picked-region')).toEqual(region);
  await app.press('id:quote-region-remove');
  await app.waitUntil(() => !app.shows('id:picked-region'), { timeout: 5000 });
  expect(app.shows('id:toolbar-selected-intro')).toBe(true);
});
