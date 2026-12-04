// The open tabs sit in the preview's header, above the frame.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`tabs sit in the preview's header (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    // in a headless browser the page's first click only wakes it: spend it on the conversation's switch (it shows, so a
    // press that lands only flashes it)
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    // a second tab beside the composition
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'ctaButton');
    await app.press('id:palette-row-asset:ctaButton');
    await app.waitFor('id:tab-asset-ctaButton', { timeout: 10000 });
    await app.wait(1500);

    // the tabs are in the preview's header, over the frame
    const strip = app.layout('id:tab-strip')!,
      preview = app.layout('id:panel-preview')!;
    expect(strip.y).toBeGreaterThanOrEqual(preview.y);
    expect(strip.y + strip.height).toBeLessThan(app.layout('id:stage-frame')!.y);
    await app.screenshot(out(`tabs-preview-only-${colorScheme}`));
  });
