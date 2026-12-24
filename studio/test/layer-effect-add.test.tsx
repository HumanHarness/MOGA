// A layer shows a wand on its row in the tab column (studio/features/layer-effect-add.tsx): it lists blur, glow, shadow
// and grade, each saying what it does, and one picked is added at the end of the layer's chain before Output, picked,
// in one edit. In compositions/layers.tsx's `badge`, a glow. Against `moga serve --project <a copy of examples/tobs
// with engine/fixture/source/layers.tsx as compositions/layers.tsx>` on its default port:
// nsh test --target web test/layer-effect-add.test.tsx. Pictures land in out/studio-nsh/layer-effect-add-*.png.
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`add an effect to a layer from its row (${colorScheme})`, async () => {
    const app = await open('./tsx-nodes-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.server': SERVER,
        'moga.ask-analytics': 'off',
        'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
        'moga.launcher': 'off',
        'moga.tabs': JSON.stringify({ width: 360 }),
      },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('f6');
    await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    await app.waitFor('id:layer-effect-add-badge', { timeout: 10000 });
    await app.screenshot(out(`layer-effect-add-row-${colorScheme}`));

    await app.press('id:layer-effect-add-badge');
    await app.waitFor('id:menu-layer-effect-badge-Glow', { timeout: 3000 });
    expect(app.texts().some((t: string) => t.startsWith('发光'))).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`layer-effect-add-menu-${colorScheme}`));
    await app.press('id:menu-layer-effect-badge-Glow');

    // written after Draw, before Output, and picked: the layer's rows open on it
    await app.waitUntil(() => app.shows('id:tsx-node-glow1') || app.shows('id:tsx-layer-badge-tree'), { timeout: 10000 });
    if (!app.shows('id:tsx-node-glow1')) await app.press('id:tsx-layer-badge-tree');
    await app.waitFor('id:tsx-node-glow1', { timeout: 5000 });
    await app.wait(600);
    await app.screenshot(out(`layer-effect-add-done-${colorScheme}`));

    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:tsx-node-glow1'), { timeout: 5000 });
  }, 120000);
