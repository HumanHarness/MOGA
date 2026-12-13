// 调整: an element of the composition in front, its values and keyframes tuned there (only a composition opens). An
// element picked, the selection toolbar's 调整 opens its values right under its row in the tab column's element list
// (not under the whole list), and its chips and keyframes over the play bar; ◇ on a value starts its keyframes, the
// toggle shows its values with keyframes alone or all of them, and picking nothing ends it. A double click on a shape's
// row opens nothing. Desktop size, light and dark; pictures land in out/studio-nsh/element-adjust-*.png.
// Against a running `moga serve` on its default port: nsh test --target web test/element-adjust.test.tsx
import { expect, open, test } from 'nsh/test';

import { openWords } from './words';
const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`adjust an element's values and keyframes in its composition (${colorScheme})`, async () => {
    const app = await open('./elements-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.server': SERVER,
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.tabs': JSON.stringify({ width: 300 }),
      },
    });
    const shot = (what: string) => app.screenshot(out(`element-adjust-${what}-${colorScheme}`));
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    // the project is shared with the other tests: the demo composition goes again whatever happens
    try {
      await app.waitFor('id:tab-composition-list-demo', { timeout: 15000 });
      await app.waitFor('id:element-row-demo-card', { timeout: 10000 });
      await app.wait(1500);

      // a shape opens nothing: a double click on its row leaves the composition in front
      await app.press('id:element-row-demo-card');
      await app.press('id:element-row-demo-card');
      await app.wait(1000);
      expect(app.shows('id:tab-doc-layer:list-demo##demo-card')).toBe(false);

      // Selection leaves disclosure alone. The chevron opens and closes the same row.
      expect(app.shows('id:element-values-demo-card')).toBe(false);
      await app.press('id:element-adjust-demo-card');
      await app.waitFor('id:element-values-demo-card');
      await app.press('id:element-adjust-demo-card');
      await app.waitUntil(() => !app.shows('id:element-values-demo-card'));
      await app.press('id:element-adjust-demo-card');
      await app.waitFor('id:element-values-demo-card', { timeout: 5000 });
      await app.waitFor('id:param-row-x', { timeout: 10000 });
      const row = app.layout('id:element-row-demo-card')!;
      const values = app.layout('id:element-values-demo-card')!;
      const next = app.layout('id:element-row-demo-shot')!;
      expect(values.y).toBeGreaterThanOrEqual(row.y + row.height - 1);
      expect(next.y).toBeGreaterThanOrEqual(values.y + values.height - 1);
      await app.wait(400);
      await shot('values');

      // the toolbar moved up off the play bar, so its rows show
      await openWords(app);
      await app.drag('id:toolbar-top', { x: -40, y: -330 });
      await app.wait(300);
      // ◇ starts x's keyframes at the playhead: its chip shows over the play bar, with the keyframe row
      await app.press('id:param-key-toggle-x');
      await app.waitFor('id:key-chip-x', { timeout: 5000 });
      await app.waitFor('id:playbar-keys', { timeout: 5000 });
      // with keyframes, only the keyed values are listed; the toggle lists all of them
      await app.waitUntil(() => !app.shows('id:param-row-y'), { timeout: 5000 });
      await app.wait(400);
      await shot('keyed');
      await app.press('id:element-values-toggle-demo-card');
      await app.waitFor('id:param-row-y', { timeout: 5000 });
      await app.wait(400);
      await shot('all');

      // Closing disclosure hides the values.
      await app.press('id:element-adjust-demo-card');
      await app.waitUntil(() => !app.shows('id:element-values-demo-card'), { timeout: 5000 });
      expect(app.shows('id:key-chips')).toBe(false);
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 150000);

// 预合成: an element picked, the row's right-click menu moves it into a new composition of its own, nested in its place
// (nest_elements); the snack bar names it and offers to open it, and the undo key puts it back.
test('nest a picked element into a new composition from its menu', async () => {
  const app = await open('./elements-entry.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ width: 300 }) },
  });
  await app.waitFor('id:stage-ready', { timeout: 30000 });
  await app.drag('id:rail-chat', { x: 0, y: 0 });
  await app.keyboard.press('f6');
  try {
    await app.waitFor('id:element-row-demo-swatch', { timeout: 15000 });
    await app.wait(1500);
    await app.rightClick('id:element-row-demo-swatch');
    await app.waitFor('id:menu-precompose', { timeout: 3000 });
    // a shape: 打开 is not offered
    expect(app.shows('id:menu-open')).toBe(false);
    await app.press('id:menu-precompose');
    await app.waitFor('id:notice-action', { timeout: 10000 });
    // its place is taken by a composition element of the same id, showing the new composition: that one opens
    await app.wait(1500);
    await app.rightClick('id:element-row-demo-swatch');
    await app.waitFor('id:menu-open', { timeout: 5000 });
    await app.wait(300);
    await app.screenshot(out('element-adjust-precomposed-light'));
    await app.keyboard.press('escape');
    await app.wait(300);
    await app.keyboard.press('escape');
    // the undo key puts the shape back: no 打开 again
    await app.keyboard.press('mod+z');
    await app.wait(1500);
    await app.rightClick('id:element-row-demo-swatch');
    await app.waitFor('id:menu-delete', { timeout: 5000 });
    expect(app.shows('id:menu-open')).toBe(false);
    await app.keyboard.press('escape');
  } finally {
    await app.keyboard.press('f7');
    await app.wait(1500);
  }
}, 120000);
