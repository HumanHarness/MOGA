// A cloud project not on this computer shows, on the Home, the cover another computer sent with it (ops/cloud.ts
// sendCover), in 最近 and in 云端空间. Against a `moga serve` signed in to a local Hub (pnpm hub:local --sign-in-as
// <name>) in whose cloud another MOGA home saved a project and made its cover (cloud_save, project_cover).
// nsh test --target web test/home-cloud-cover.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const READY = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1', 'moga.setup': 'done', 'moga.seen-version': '9.9.9' };

for (const colorScheme of ['light', 'dark'] as const)
  test(`a cloud project's cover (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme, network: 'live', storage: READY });
    await app.waitFor('id:launch-account', { timeout: 20000 });
    await app.wait(3000);
    await app.screenshot(out(`home-cloud-cover-recent-${colorScheme}`));
    await app.press('id:home-nav-cloud');
    await app.waitFor('id:home-cloud-grid', { timeout: 5000 });
    await app.wait(2000);
    await app.screenshot(out(`home-cloud-cover-${colorScheme}`));
    expect(app.texts()).toContain('Tobs');
    expect(app.texts()).not.toContain('这个空间还没有云端工程。');
    expect(app.count('id:launch-cloud-cover')).toBeGreaterThan(0);
  });
