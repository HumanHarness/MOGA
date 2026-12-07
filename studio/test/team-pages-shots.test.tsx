// Settings' three pages about who one is and what one pays, light and dark: 账号 (who you are: your plan and your role
// in each organization), 组织 (its members and invitations, managed there) and 方案与账单 (your plan and what the
// organization pays). Against `moga serve` signed in to a local Hub where the person owns a paid organization with
// members and open invitations (WorkOS and Waffo stand-ins).
// nsh test --target web test/team-pages-shots.test.tsx
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const)
  test(`account, organization and billing ${colorScheme}`, async () => {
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
    const shot = (name: string) => app.screenshot(`../out/studio-nsh/team-page-${name}-${colorScheme}.png`);
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-screen');
    await app.press('id:settings-nav-org');
    await app.waitFor('id:org-invite', { timeout: 10000 });
    await app.wait(500);
    await shot('org');
    await app.press('id:org-invite');
    await app.waitFor('id:team-step-invite', { timeout: 10000 });
    await app.wait(500);
    await shot('invite');
    await app.press('id:team-close');
    await app.press('id:settings-nav-account');
    await app.waitFor('id:account-identity', { timeout: 10000 });
    const row = await app.layout('id:account-identity');
    if (row) await app.scroll('id:settings', row.y - 200);
    await app.wait(500);
    await shot('account');
    await app.press('id:settings-nav-billing');
    await app.waitFor('id:org-change-seats', { timeout: 10000 });
    await app.wait(500);
    await shot('billing');
  }, 180000);
