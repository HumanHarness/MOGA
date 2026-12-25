// A film in TSX in front has what the preview offers any composition: 批注 beside play, about the moment shown, whose words
// can be kept as a good or a bad example; and the chip that says what is hidden, which shows it again.
import { expect, test } from 'nsh/test';
import { quiet } from './place';
import { open } from './studio';
import { openWords } from './words';

test('a film in TSX is commented on, judged, and told what of it is hidden', async () => {
  const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900 });
  await app.waitFor('id:rail-timeline', { timeout: 30000 });
  await app.film('street');
  await app.staged({ timeout: 30000 });

  await quiet(app);
  await app.press('id:comment-frame');
  await openWords(app, 5000);
  await app.type('id:toolbar-draft', '节奏刚好');
  await app.press('id:toolbar-good');
  await app.press('id:toolbar-send');
  await app.waitUntil(() => app.requests().some((r) => r.url.endsWith('/mark_example')), { timeout: 5000 });
  const mark = JSON.parse(app.requests().find((r) => r.url.endsWith('/mark_example'))!.body!);
  expect([mark.composition, mark.scope, mark.verdict]).toEqual(['street', 'frame', 'good']);
  await app.keyboard.press('escape');

  await app.press('id:rail-timeline');
  await app.waitFor('id:timeline-clip-v1/street', { timeout: 10000 });
  await app.drag('id:timeline-clip-v1/street', { x: 0, y: 0 });
  expect(app.shows('id:visibility')).toBe(false);
  await app.keyboard.press('h');
  await app.waitFor('id:visibility', { timeout: 5000 });
  await app.press('id:visibility');
  await app.waitUntil(() => !app.shows('id:visibility'), { timeout: 5000 });
}, 120000);
