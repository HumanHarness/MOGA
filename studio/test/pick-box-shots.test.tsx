// Light and dark pictures of pick boxes on a bar chart: a bar that grows and shrinks by its clip outlined as drawn
// at each moment, and the name tabs of elements at the frame's right edge on one line (icon and name, an ellipsis
// past 240 points, moved left rather than past the edge). Against `moga serve --port 8790` on a project whose first
// composition is the bar chart in the PR (bars.json, with two overlapping badges, the first nearer); pictures in out/pick-box/.
// nsh test --target web test/pick-box-shots.test.tsx
import { open, test, type App } from 'nsh/test';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const shot = (app: App, name: string, scheme: string) => app.screenshot(`../out/pick-box/${name}-${scheme}.png`);
const at = async (app: App, t: string) => {
  await app.clear('id:clock');
  await app.type('id:clock', t);
  await app.submit('id:clock');
  await app.wait(700);
};
/** Adds an element to the picks by its name, from the selection toolbar's 附近 row (a click on the frame's middle first
 * when nothing is picked yet). */
const pick = async (app: App, layer: string) => {
  if (!app.shows('id:selection-toolbar')) await app.drag('id:inspector', { x: 0, y: 0 });
  await openWords(app, 5000);
  await app.waitFor('id:selection-toolbar', { timeout: 5000 });
  await app.waitFor(`id:toolbar-nearby-${layer}`, { timeout: 5000 });
  await app.press(`id:toolbar-nearby-${layer}`);
  await app.wait(400);
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`pick boxes follow what is drawn and keep their tabs on the frame (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    for (const l of ['bar-3', 'bar-12', 'december-peak-annotation-callout-for-the-chart']) await pick(app, l);
    await at(app, '0.3');
    await app.wait(800);
    await shot(app, 'growing', colorScheme);
    await at(app, '1');
    await shot(app, 'grown', colorScheme);
    await at(app, '2.5');
    await shot(app, 'settled', colorScheme);
    // two that overlap, the nearer picked first: its box and name are still drawn over the farther one's
    await app.press('id:toolbar-close');
    for (const l of ['near-badge', 'far-badge']) await pick(app, l);
    await at(app, '2.5');
    await shot(app, 'stacked', colorScheme);
  }, 120000);
