// A row pressed in the element list is what is picked everywhere (docs/decisions/studio.md#selection-model): the keys
// and the row's own menu are about it, and what is picked on the timeline lights its row.
import { expect, test } from 'nsh/test';
import { quiet } from './place';
import { open } from './studio';

const ROW = 'id:tsx-layer-stamp-a';

test('an element picked in the list is hidden and deleted by the keys, and brought back', async () => {
  const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900 });
  await app.waitFor('id:rail-timeline', { timeout: 30000 });
  await app.film('intro');
  await app.waitFor(ROW, { timeout: 15000 });
  await quiet(app);
  await app.press(ROW);
  await app.waitUntil(() => app.accessibility(ROW)?.selected === true, { timeout: 3000 });
  await app.keyboard.press('h');
  await app.waitFor('id:visibility', { timeout: 5000 });
  await app.keyboard.press('h');
  await app.waitUntil(() => !app.shows('id:visibility'), { timeout: 5000 });

  await app.keyboard.press('backspace');
  await app.waitUntil(() => !app.shows(ROW), { timeout: 5000 });
  const sent = JSON.parse(app.requests().find((r) => r.url.endsWith('/delete_elements'))!.body!);
  expect([sent.composition, sent.elements]).toEqual(['compositions/intro.tsx', ['stamp-a']]);
  await app.press('id:notice-action');
  await app.waitFor(ROW, { timeout: 5000 });
}, 90000);

test('a right click on a row is about that element', async () => {
  const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900 });
  await app.waitFor('id:rail-timeline', { timeout: 30000 });
  await app.film('intro');
  await app.waitFor(ROW, { timeout: 15000 });
  await quiet(app);
  await app.choose(ROW, '删除');
  await app.waitUntil(() => !app.shows(ROW), { timeout: 5000 });
  await app.press('id:notice-action');
  await app.waitFor(ROW, { timeout: 5000 });
}, 90000);
