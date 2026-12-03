// The interface zoom on the desktop: Ctrl/⌘ + and − scale the whole window, Ctrl/⌘ 0 goes back to actual size, the
// level is kept, presses still land where things are drawn, and Settings › Appearance shows and changes it.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/ui-zoom-${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`interface zoom (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.wait(500);
    await app.screenshot(out(`100-${colorScheme}`));
    const rail = app.layout('id:rail-settings')!;

    // two steps up: 110 %, then 125 %, kept on this device
    await app.keyboard.press('mod+plus');
    await app.keyboard.press('mod+plus');
    await app.waitUntil(() => app.storage()['moga.zoom'] === '1.25', { timeout: 3000 });
    await app.waitFor('text:界面缩放：125%', { timeout: 3000 });
    await app.wait(500);
    await app.screenshot(out(`125-${colorScheme}`));
    // laid out in the content's points: the window holds 1440 / 1.25 of them across
    const zoomed = app.layout('id:rail-settings')!;
    expect(zoomed.y < rail.y).toBe(true);

    // a press lands on what is drawn there: Settings opens, and its Appearance page shows the level
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-zoom', { timeout: 5000 });
    expect(app.value('id:settings-zoom') ?? app.texts().find((t) => t === '125%')).toBe('125%');
    await app.screenshot(out(`settings-${colorScheme}`));
    await app.press('id:settings-zoom-out');
    await app.waitUntil(() => app.storage()['moga.zoom'] === '1.1', { timeout: 3000 });

    // Ctrl/⌘ 0: actual size, nothing kept
    await app.keyboard.press('mod+0');
    await app.waitUntil(() => app.storage()['moga.zoom'] === undefined, { timeout: 3000 });
    await app.waitFor('text:界面缩放：100%', { timeout: 3000 });
    await app.press('id:settings-nav-keys');
    await app.waitFor('id:key-ui-zoom-in', { timeout: 3000 });
    await app.screenshot(out(`keys-${colorScheme}`));
    await app.press('id:rail-settings');
  }, 120000);
