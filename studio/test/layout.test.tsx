// A press on a panel's handle hides it; its rail switch brings it back where it was. The preview is a panel too: put
// away, the timeline has the whole height.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });
import { libraryBesideChat } from './place';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`hide and bring back panels (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await libraryBesideChat(app);
    const x = app.layout('id:panel-library')!.x;
    await app.screenshot(out(`layout-right-${colorScheme}`));
    await app.rightClick('id:handle-library');
    await app.press('id:close-library');
    await app.wait(300);
    expect(app.shows('id:panel-library')).toBe(false);
    await app.press('id:rail-library');
    await app.waitFor('id:panel-library');
    expect(Math.abs(app.layout('id:panel-library')!.x - x)).toBeLessThan(2);
    await app.rightClick('id:handle-library');
    await app.press('id:close-library');
    const before = app.layout('id:timeline')!.height;
    await app.press('id:rail-preview');
    await app.wait(500);
    expect(app.shows('id:stage')).toBe(false);
    expect(app.layout('id:timeline')!.height).toBeGreaterThan(before + 200);
    await app.screenshot(out(`layout-no-preview-${colorScheme}`));
    await app.press('id:rail-preview');
    await app.waitFor('id:stage');
    expect(app.layout('id:stage')!.y).toBeLessThan(app.layout('id:timeline')!.y);
  }, 90000);
