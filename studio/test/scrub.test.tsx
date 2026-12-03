// The playhead follows the pointer: with a stretch selected (its two ends on the ruler), grabbing the red head and
// dragging moves it by exactly as far as the pointer went, wherever the finger went down.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

test('dragging the playhead follows the pointer while a stretch is selected', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage-ready', { timeout: 20000 });
  // pick the action scene: its stretch (5.33–8.00 s) gets its two ends on the ruler
  await app.press('label:场景 action');
  await app.waitFor('id:range-from');
  const head = () => app.layout('id:playhead')!;
  // start from the middle of the action scene
  await app.clear('id:clock');
  await app.type('id:clock', '6.5');
  await app.submit('id:clock');
  const x0 = head().x;
  await app.drag('id:playhead', { x: -200 });
  const moved = head().x - x0;
  expect(Math.abs(moved + 200)).toBeLessThan(4);
  await app.drag('id:playhead', { x: 120 });
  expect(Math.abs(head().x - x0 + 80)).toBeLessThan(4);
  // the stretch did not move
  expect(app.shows('id:range-from')).toBe(true);
}, 90000);
