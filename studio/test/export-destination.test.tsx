// Headless against moga serve with a composition open. Only the native Windows picker is replaced.
import { expect, test } from 'nsh/test';
import { open } from './studio';

test('cancelling or failing to open the export picker leaves the video unqueued', async () => {
  let cancelled = true;
  let picks = 0;
  const app = await open('../App.tsx', {
    width: 1280,
    height: 800,
    platform: 'windows',
    locale: 'en-US',
    storage: {
      'moga.tour': 'done',
      'moga.seen-version': '99.0.0',
      'moga.settings': JSON.stringify({ ui: 'en' }),
    },
    modules: {
      process: {
        'default.platform': 'windows',
        run: () => {
          picks++;
          return { code: cancelled ? 0 : 1, stdout: '', stderr: '' };
        },
      },
    },
  });
  await app.waitFor('id:export-video', { timeout: 20000 });
  await app.press('id:export-video');
  await app.press('id:export-start');
  await app.waitUntil(() => picks === 1);
  expect(app.shows('id:export-dialog')).toBe(true);
  cancelled = false;
  await app.press('id:export-start');
  await app.waitFor('text:Could not open the folder picker.');
  expect(app.shows('id:export-dialog')).toBe(true);
  expect(app.shows('id:export-success')).toBe(false);
  expect(app.requests().filter((r) => /\/api\/ops\/(pin|render)$/.test(r.url))).toHaveLength(0);
});
