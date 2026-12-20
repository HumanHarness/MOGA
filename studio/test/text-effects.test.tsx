// Against a project whose compositions/layers.tsx has a single centred <Text id="title" ... />.
// Serve the project on port 8790. Run nsh test --target web test/text-effects.test.tsx
import { expect, open, test } from 'nsh/test';

for (const colorScheme of ['light', 'dark'] as const)
  test(`a text takes picture effects and keeps editable words (${colorScheme})`, async () => {
    const app = await open('./palette-effects-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.server': process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790',
        'moga.ask-analytics': 'off',
        'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
        'moga.launcher': 'off',
        'moga.tabs': JSON.stringify({ width: 360 }),
      },
    });
    const shot = async (step: string) => {
      await app.wait(400);
      await app.screenshot(`../out/studio-nsh/text-effects-${step}-${colorScheme}.png`);
    };
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('f6');
    await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    const wand = 'id:layer-effect-add-title';
    const words = 'id:tsx-node-title-text';
    const undo = async () => {
      await app.keyboard.press('mod+z');
      await app.waitUntil(() => !app.shows(words), { timeout: 10000 });
      expect(app.shows(wand)).toBe(true);
    };
    await shot('before');
    await app.press(wand);
    await app.waitFor('id:palette-row-effect:blur');
    await app.type('id:palette-input', '强模糊');
    await app.waitFor('id:palette-row-effect:blur-strong');
    await shot('palette');
    await app.keyboard.press('enter');
    const key = 'id:tsx-value-blur1-radius-key';
    await app.waitFor(key, { timeout: 10000 });
    expect(app.shows(words)).toBe(true);
    await shot('after');
    await app.press(key);
    await app.waitUntil(() => app.accessibility(key)?.name === '删掉这个关键帧', { timeout: 10000 });
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => app.accessibility(key)?.name === '在这里加关键帧', { timeout: 10000 });
    await undo();

    for (const route of ['target', 'row', 'lane', 'frame']) {
      if (route === 'lane') {
        await app.press('id:rail-timeline');
        await app.waitFor('id:timeline-clip-title', { timeout: 10000 });
      }
      await app.press('id:rail-search');
      await app.type('id:palette-input', '金色');
      const card = 'id:palette-row-effect:glow-gold';
      await app.waitFor(card);
      if (route === 'target') await app.press('id:palette-effect-target-title');
      else if (route === 'frame') await app.drag(card, 'id:inspector');
      else await app.drag(card, route === 'row' ? 'id:tsx-layer-title' : 'id:timeline-clip-title');
      await shot(route);
      await app.waitFor('id:tsx-node-glow1', { timeout: 10000 });
      expect(app.shows(words)).toBe(true);
      if (route === 'frame') {
        await app.press('id:rail-search');
        await app.type('id:palette-input', '金色');
        await app.waitFor(card);
        await app.drag(card, 'id:inspector');
        await app.waitFor('id:tsx-node-glow2', { timeout: 10000 });
        expect(app.shows('id:tsx-node-glow1')).toBe(true);
        await app.keyboard.press('mod+z');
        await app.waitUntil(() => !app.shows('id:tsx-node-glow2'), { timeout: 10000 });
        expect(app.shows(words)).toBe(true);
      }
      await undo();
    }
  }, 120000);
