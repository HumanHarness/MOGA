// A model shows its maker's mark (the same marks as Tobs'): on the composer's model button and in its list, and in
// Settings' Agent page, where each agent says how it is reached (a subscription or an API key) and whose.
// nsh test --target web test/brands.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`models show their makers' marks (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    if (!app.shows('id:engine-pick')) await app.press('id:rail-chat');
    await app.waitFor('id:engine-pick');
    // the button shows the chosen model's mark, the list every model's
    await app.waitUntil(() => ['deepseek', 'claudecode', 'codex'].some((b) => app.shows(`id:brand-${b}`)), { timeout: 5000 });
    await app.press('id:engine-pick');
    await app.waitFor('id:brand-claudecode');
    expect(app.shows('id:brand-codex')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`brands-picker-${colorScheme}`));
    await app.keyboard.press('Escape');
    // Settings › Agent: each agent's mark, and the mark of whose subscription or key it uses
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-agent');
    await app.waitFor('id:connect-deepseek');
    expect(app.shows('id:connect-deepseek >> id:brand-deepseek')).toBe(true);
    expect(app.shows('id:connect-deepseek >> id:brand-opencode')).toBe(true);
    expect(app.shows('id:connect-claude >> id:brand-claudecode')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`brands-settings-${colorScheme}`));
  }, 60000);
