// Pointing at several things at once: in add mode (moga.pickMode) a click on the timeline's blocks (and on the frame) adds to what is picked, no
// Shift needed, so feedback names every component it is about and the seconds they span together; a click on empty
// space or Escape lets it go. nsh test test/multiselect.test.tsx (no --target), against a freshly seeded demo.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

test('a click adds to what is picked, Escape lets it go', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.pickMode': 'add', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:part-intro-kicker', { timeout: 20000 });
  // the frame is a canvas: no button to start circling
  expect(app.shows('id:circle')).toBe(false);
  // no Shift: each click adds
  await app.drag('id:part-intro-kicker', { x: 0 });
  await app.drag('id:part-intro-headline', { x: 0 });
  await app.drag('id:part-intro-sub', { x: 0 });
  await app.waitFor('text:kicker、headline、sub', { timeout: 5000 });
  expect(app.shows('text:3 个组件')).toBe(true);
  // a click on a picked one takes it out (after a pause, so it is not a double click)
  await app.wait(600);
  await app.drag('id:part-intro-headline', { x: 0 });
  await app.waitFor('text:kicker、sub', { timeout: 5000 });
  // Escape lets them all go
  await app.keyboard.press('escape');
  await app.waitUntil(() => !app.shows('id:part-intro-kicker >> id:picked') && !app.shows('id:part-intro-sub >> id:picked'), { timeout: 5000 });
}, 60000);

test('clicks pick elements on several tracks and in several scenes', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.pickMode': 'add', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:part-intro-kicker', { timeout: 20000 });
  await app.drag('id:part-intro-kicker', { x: 0 });
  // another track in another scene, then a third track in a third scene
  await app.drag('id:part-action-cta', { x: 0 });
  await app.drag('id:part-team-card2', { x: 0 });
  await app.waitFor('text:kicker、cta、card2', { timeout: 5000 });
  expect(app.shows('text:3 个组件')).toBe(true);
  // the group rows push the cta row below the panel's edge: the label above already names it
  for (const id of ['part-intro-kicker', 'part-team-card2']) expect(app.shows(`id:${id} >> id:picked`)).toBe(true);
  expect(app.shows('id:part-intro-headline >> id:picked')).toBe(false);
  // click one of them again: it leaves, the others stay
  await app.wait(600);
  await app.drag('id:part-team-card2', { x: 0 });
  await app.waitFor('text:kicker、cta', { timeout: 5000 });
  expect(app.shows('id:part-team-card2 >> id:picked')).toBe(false);
  expect(app.shows('id:part-intro-kicker >> id:picked')).toBe(true);
}, 60000);
