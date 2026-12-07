// Organizations in Settings › 账号, light and dark: one paid by a yearly subscription (its members, an open invitation,
// how it pays and its seats), one whose last charge failed, and one waiting for its first payment (how to pay).
// Against `moga serve` signed in to a local Hub holding those three, owned by the person (their states as
// hub/org-life.ts names them: active, past_due, pending).
// nsh test --target web test/org-billing-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const)
  test(`organization billing ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-screen');
    await app.press('id:settings-nav-account');
    await app.waitFor('id:orgs', { timeout: 10000 });
    for (const [id, name, shot, shows] of [
      ['org_7', '新品发布小组', 'pending', 'id:org-pay'],
      ['org_5', 'Launch Film Team', 'past-due', 'id:org-state-past_due'],
      ['org_1', '青柠动画工作室', 'active', 'id:org-change-seats'],
    ] as const) {
      await app.press(`label:${name}`);
      await app.waitFor(`id:org-detail-${id}`, { timeout: 10000 });
      // the organization's row at the top of the page
      const row = await app.layout(`id:org-${id}`);
      await app.scroll('id:settings', row.y - 120);
      await app.wait(400);
      expect(app.shows(shows)).toBe(true);
      await app.screenshot(`../out/studio-nsh/org-billing-${shot}-${colorScheme}.png`);
    }
  }, 120000);
