// A browser in the phone layout (a phone's browser, or `moga.phone` = on at a phone's size) draws it: the stage, the
// conversation's drawer and the bar in a project, and Settings over the start screen. Android's back button is
// registered on Android only; the web's nsh/mobile has no `BackHandler.on`, and calling it blanked the window (#617).
// nsh test --target web test/phone-web.test.tsx, against a seeded demo (node scripts/studio-seed.ts) served on 8790.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/phone/${name}.png`;
const phoneAt = (colorScheme: 'light' | 'dark', storage: Record<string, string>) =>
  open('../App.tsx', {
    locale: 'zh-CN',
    width: 393,
    height: 852,
    colorScheme,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.phone': 'on', ...storage },
  });

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a browser at a phone's size: a project in the phone layout (${colorScheme})`, async () => {
    const app = await phoneAt(colorScheme, { 'moga.launcher': 'off' });
    await app.waitFor('id:phone-stack', { timeout: 20000 });
    await app.waitFor('id:phone-stage', { timeout: 20000 });
    await app.waitFor('id:chat-pane', { timeout: 20000 });
    await app.waitFor('id:phone-tab-settings');
    expect(app.layout('id:layout')).toBeNull();
    await app.wait(1500);
    await app.screenshot(out(`web-project-${colorScheme}`));
  }, 120000);

  test(`a browser at a phone's size: Settings over the start screen (${colorScheme})`, async () => {
    const app = await phoneAt(colorScheme, {});
    await app.waitFor('id:launch-settings', { timeout: 20000 });
    await app.press('id:launch-settings');
    await app.waitFor('id:phone-settings-list');
    await app.wait(500);
    await app.screenshot(out(`web-home-settings-${colorScheme}`));
  }, 120000);
}
