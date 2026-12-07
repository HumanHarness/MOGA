// Buying Team in the Studio, light and dark: Settings › 组织 with no organization, then each step of the Team dialog
// (team and seats, by card or paid once, paying, waiting for the payment, inviting, done) and the organization it opened.
// Against `moga serve` signed in to a local Hub where the person is in no organization and a checkout is paid by itself a
// few seconds after it opens (WorkOS and Waffo stand-ins).
// nsh test --target web test/team-flow-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const)
  test(`buying Team ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
      },
    });
    const shot = (name: string) => app.screenshot(`../out/studio-nsh/team-${name}-${colorScheme}.png`);
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-screen');
    await app.press('id:settings-nav-org');
    await app.waitFor('id:org-buy', { timeout: 10000 });
    await app.wait(400);
    await shot('1-none');
    await app.press('id:org-buy');
    await app.waitFor('id:team-step-start');
    await app.type('id:team-name', colorScheme === 'light' ? '青柠动画工作室' : '青柠动画 B 组');
    await app.press('id:team-more');
    await app.press('id:team-more');
    await app.press('id:team-more');
    await app.wait(500);
    await shot('2-start');
    // paid once (WeChat Pay, Alipay): three months
    await app.press('id:team-way-prepaid');
    await app.press('id:team-months-3');
    await app.wait(400);
    await shot('2-start-prepaid');
    await app.press('id:team-next');
    await app.waitFor('id:team-step-pay', { timeout: 10000 });
    await app.wait(500);
    await shot('3-pay-prepaid');
    await app.press('id:team-pay');
    await app.waitFor('id:team-waiting', { timeout: 10000 });
    expect(app.openedUrls().some((u) => u.startsWith('https://checkout.waffo.ai/'))).toBe(true);
    await app.wait(600);
    await shot('4-waiting');
    await app.waitFor('id:team-step-invite', { timeout: 20000 });
    for (const e of ['zhou@qingning.studio', 'mia@qingning.studio', 'kai.lee@example.com']) {
      await app.type('id:team-email', e);
      await app.submit('id:team-email');
    }
    await app.wait(600);
    await shot('5-invite');
    await app.press('id:team-send');
    await app.waitFor('id:team-step-done', { timeout: 15000 });
    await app.wait(500);
    await shot('6-done');
    await app.press('id:team-finish');
    await app.waitFor('id:org-invite', { timeout: 10000 });
    await app.wait(500);
    await shot('7-org');
  }, 180000);
