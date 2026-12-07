// The Home's 云端空间 lists one's own cloud projects, which the Hub names by one's account id, and the sidebar counts
// them. Against a `moga serve` signed in to a local Hub (pnpm hub:local --sign-in-as <name>) with a project saved to
// the cloud (cloud_save).
// nsh test --target web test/home-cloud-own.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const READY = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1', 'moga.setup': 'done', 'moga.seen-version': '9.9.9' };

for (const colorScheme of ['light', 'dark'] as const)
  test(`one's own cloud projects (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme, network: 'live', storage: READY });
    await app.waitFor('id:launch-account', { timeout: 20000 });
    await app.press('id:home-nav-cloud');
    await app.waitFor('id:home-cloud', { timeout: 5000 });
    await app.wait(3000);
    await app.screenshot(out(`home-cloud-own-${colorScheme}`));
    expect(app.shows('id:home-cloud-grid')).toBe(true);
    expect(app.texts()).toContain('Tobs');
  });
