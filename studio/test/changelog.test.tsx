// The changelog: Settings › 通用 › 更新日志 opens every version's changes in a dialog, with a link to the website.
// On opening, a version newer than the one last seen shows its changes by itself (which versions: test/changelog.test.ts).
// nsh test --target web test/changelog.test.tsx (against a running `moga serve`)
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const) {
  test(`changelog from Settings (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.launcher': 'off', 'moga.settings': ZH },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    // a first launch shows no changelog: the onboarding greets a new person
    await app.wait(1500);
    expect(app.shows('id:changelog-dialog')).toBe(false);
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-general');
    await app.waitFor('id:settings-changelog', { timeout: 5000 });
    await app.scroll('id:settings', 1400);
    await app.wait(400);
    await app.screenshot(`../out/studio-nsh/changelog-row-${colorScheme}.png`);
    await app.press('id:settings-changelog-open');
    await app.waitFor('id:changelog-0.1.0', { timeout: 5000 });
    await app.wait(600);
    await app.screenshot(`../out/studio-nsh/changelog-${colorScheme}.png`);
    await app.press('id:changelog-close');
    await app.wait(400);
    expect(app.shows('id:changelog-dialog')).toBe(false);
  });
}

// in Chinese, light and dark, and in English
for (const [colorScheme, lang] of [
  ['light', 'zh'],
  ['dark', 'zh'],
  ['light', 'en'],
] as const) {
  const ui = JSON.stringify({ ui: lang === 'zh' ? 'zh-CN' : 'en' });
  test(`what is new since the version last seen, on opening (${colorScheme}, ${lang})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.seen-version': '0.0.1', 'moga.onboarded': '1', 'moga.settings': ui },
    });
    await app.waitFor('id:changelog-0.1.0', { timeout: 20000 });
    await app.waitFor(lang === 'zh' ? 'text:MOGA 0.1.0 带来了什么' : "text:What's new in MOGA 0.1.0");
    await app.wait(600);
    await app.screenshot(`../out/studio-nsh/changelog-new-${colorScheme}${lang === 'en' ? '-en' : ''}.png`);
    await app.press('id:changelog-close');
    await app.wait(400);
    expect(app.shows('id:changelog-dialog')).toBe(false);
  });
}
