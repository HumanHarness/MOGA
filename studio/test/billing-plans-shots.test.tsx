// Settings › 方案与账单 with sales open to a person on MOGA's 14-day Plus trial, light and dark: 档位 says when the
// trial ends and that they may subscribe now, and 选择档位 lays Plus, Pro and Studio side by side (by the month, then
// by the year), each with its own subscribe button; 账号's 退出登录 in the error colour.
// Against `moga serve` whose MOGA_HUB_URL is a local Hub (hub/local.ts) with live billing rehearsed on Test Mode config
// (WAFFO_LIVE_ENV=test, WAFFO_LIVE_CHECKOUT=on and a stand-in store, keys and products), signed in (hub_sign_in).
// nsh test --target web test/billing-plans-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const)
  test(`billing plans ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    const shot = (name: string) => app.screenshot(`../out/studio-nsh/billing-${name}-${colorScheme}.png`);
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-screen');
    await app.press('id:settings-nav-billing');
    await app.waitFor('id:plan-tile-studio', { timeout: 10000 });
    expect(app.shows('id:plan-trial-note')).toBe(true);
    await app.wait(500);
    await shot('trial-monthly');
    await app.press('id:plan-interval-yearly');
    await app.wait(300);
    await shot('trial-yearly');
    await app.press('id:settings-nav-account');
    await app.waitFor('id:account-page-sign-out', { timeout: 10000 });
    await app.wait(500);
    await shot('account');
  }, 180000);
