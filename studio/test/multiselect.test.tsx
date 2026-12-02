// Pointing at several things at once: Shift-click on the timeline's blocks (and on the frame) adds to what is picked,
// so feedback names every component it is about and the seconds they span together. Holding keys needs the headless
// host: nsh test test/multiselect.test.tsx (no --target), against a freshly seeded demo.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

test('pick several components with Shift', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:part-intro-kicker', { timeout: 20000 });
  // the frame is a canvas: no button to start circling
  expect(app.shows('id:circle')).toBe(false);
  await app.drag('id:part-intro-kicker', { x: 0 });
  await app.keyboard.down('shift');
  await app.drag('id:part-intro-headline', { x: 0 });
  await app.drag('id:part-intro-sub', { x: 0 });
  await app.waitFor('text:kicker、headline、sub', { timeout: 5000 });
  expect(app.shows('text:3 个组件')).toBe(true);
  // Shift-click a picked one again: it leaves
  await app.drag('id:part-intro-headline', { x: 0 });
  await app.keyboard.up('shift');
  await app.waitFor('text:kicker、sub', { timeout: 5000 });
  // a plain click picks one again
  await app.drag('id:part-intro-headline', { x: 0 });
  await app.waitFor('text:headline');
  expect(app.shows('text:kicker、sub')).toBe(false);
}, 60000);
