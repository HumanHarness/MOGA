// A value held under the hand is drawn, not written: dragging a colour on the picker or the size slider changes the
// stage at once and writes nothing until it is let go, then writes once (one set_param, one commit, one change to the
// room for live sync). Before, the colour picker wrote on every move. Light and dark; pictures in out/studio-nsh/.
// Against a running `moga serve` (moga.server below names its address): nsh test --target web test/held-values.test.tsx
import { expect, open, test, type App } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const storage = {
  'moga.server': SERVER,
  'moga.ask-analytics': 'off',
  'moga.settings': ZH,
  'moga.launcher': 'off',
  'moga.tabs': JSON.stringify({ width: 320, params: true }),
  'moga.params': JSON.stringify({ snap: false }),
};
const writes = (app: App) => app.requests().filter((r) => r.url.includes('/api/ops/set_param')).length;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a colour dragged on the picker is drawn as it moves and written once, as it is let go (${colorScheme})`, async () => {
    const app = await open('./params-entry.tsx', { locale: 'zh-CN', width: 1600, height: 1000, colorScheme, network: 'live', storage });
    await app.waitFor('id:rail-chat', { timeout: 30000 });
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:param-tint-color', { timeout: 15000 });
      await app.wait(1500);
      await app.press('id:param-tint-color');
      await app.waitFor('id:param-tint-color-area', { timeout: 5000 });
      const before = writes(app);
      // one drag across the area: many moves, each one a new colour
      await app.drag('id:param-tint-color-area', { x: -90, y: 60 });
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
    const app = await open('./params-entry.tsx', { locale: 'zh-CN', width: 1600, height: 1000, colorScheme, network: 'live', storage });
    await app.waitFor('id:rail-chat', { timeout: 30000 });
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:param-size-range', { timeout: 15000 });
      await app.wait(1500);
      const before = writes(app);
      // one drag along the slider: many moves, each one drawn on the stage (tune), nothing written until it lifts
      await app.drag('id:param-size-range', { x: 120 });
      await app.wait(1500);
      await app.screenshot(out(`held-slider-${colorScheme}`));
      expect(writes(app) - before).toBe(1);
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 120000);
}
