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
    storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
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

test('Shift-click picks elements on several tracks and in several scenes', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:part-intro-kicker', { timeout: 20000 });
  await app.drag('id:part-intro-kicker', { x: 0 });
  await app.keyboard.down('shift');
  // another track in another scene, then a third track in a third scene
  await app.drag('id:part-action-cta', { x: 0 });
  await app.drag('id:part-team-card2', { x: 0 });
  await app.keyboard.up('shift');
  await app.waitFor('text:kicker、cta、card2', { timeout: 5000 });
  expect(app.shows('text:3 个组件')).toBe(true);
  for (const id of ['part-intro-kicker', 'part-action-cta', 'part-team-card2']) expect(app.shows(`id:${id} >> id:picked`)).toBe(true);
  expect(app.shows('id:part-intro-headline >> id:picked')).toBe(false);
  // Shift-click one of them again: it leaves, the others stay
  await app.keyboard.down('shift');
  await app.drag('id:part-action-cta', { x: 0 });
  await app.keyboard.up('shift');
  await app.waitFor('text:kicker、card2', { timeout: 5000 });
  expect(app.shows('id:part-action-cta >> id:picked')).toBe(false);
  expect(app.shows('id:part-team-card2 >> id:picked')).toBe(true);
}, 60000);
