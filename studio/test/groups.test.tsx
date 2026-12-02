import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

// each nested composition is one row, closed until opened; picking it picks all its elements
test('timeline groups open, close and pick together', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:group-block-team', { timeout: 20000 });
  // the project's first answer can redraw the rows: let it settle before pressing
  await app.wait(800);
  expect(app.shows('id:track-header-team-grain')).toBe(false);
  await app.press('id:group-toggle-team');
  await app.waitFor('id:track-header-team-grain', { timeout: 5000 });
  await app.press('id:group-header-team');
  await app.waitUntil(() => !app.shows('id:track-header-team-grain'), { timeout: 5000 });
  // a press on the block picks every element in it, and opens it
  await app.drag('id:group-block-intro', { x: 0 });
  await app.waitFor('id:track-header-intro-grain', { timeout: 5000 });
  expect(app.texts().includes('11/11')).toBe(true);
}, 60000);
