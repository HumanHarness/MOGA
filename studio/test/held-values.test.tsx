// A value held under the hand is drawn, not written: dragging a colour on the picker or the size slider changes the
// stage at once and writes nothing until it is let go, then writes once (one operation, one commit, one change to the
// room for live sync). Before, the colour picker wrote on every move. Light and dark; pictures in out/studio-nsh/.
// Against a running `moga serve` (moga.server below names its address): nsh test --target web test/held-values.test.tsx
import { expect, test, type App } from 'nsh/test';
import { open, THEMES } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const storage = {
  'moga.settings': ZH,
  'moga.tabs': JSON.stringify({ width: 320, params: true }),
  'moga.params': JSON.stringify({ snap: false }),
};
const writes = (app: App) => app.requests().filter((r) => /\/(set_param|set_tsx_attr|write_tsx_nodes)$/.test(r.url)).length;

for (const colorScheme of THEMES) {
  test(`a colour dragged on the picker is drawn as it moves and written once, as it is let go (${colorScheme})`, async () => {
    const app = await open('./params-entry.tsx', { locale: 'zh-CN', width: 1600, height: 1000, colorScheme, storage });
    await app.waitFor('id:rail-chat', { timeout: 30000 });
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:tsx-value-spinner-param:tint-color', { timeout: 15000 });
      await app.wait(1500);
      await app.press('id:tsx-value-spinner-param:tint-color');
      await app.waitFor('id:tsx-value-spinner-param:tint-color-area', { timeout: 5000 });
      const before = writes(app);
      // one drag across the area: many moves, each one a new colour
      await app.drag('id:tsx-value-spinner-param:tint-color-area', { x: -90, y: 60 });
      await app.wait(1500);
      expect(writes(app) - before).toBe(1);
      await app.screenshot(out(`held-color-${colorScheme}`));
    } finally {
      await app.keyboard.press('escape');
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 120000);

  test(`the size slider dragged is written once, as it lifts (${colorScheme})`, async () => {
    const app = await open('./params-entry.tsx', { locale: 'zh-CN', width: 1600, height: 1000, colorScheme, storage });
    await app.waitFor('id:rail-chat', { timeout: 30000 });
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:tsx-value-spinner-param:size-slider', { timeout: 15000 });
      await app.wait(1500);
      const before = writes(app);
      // one drag along the slider: many moves, each one drawn on the stage (tune), nothing written until it lifts
      await app.drag('id:tsx-value-spinner-param:size-slider', { x: 120 });
      await app.wait(1500);
      await app.screenshot(out(`held-slider-${colorScheme}`));
      expect(writes(app) - before).toBe(1);
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 120000);
}
