// The start screen with the person's cloud projects, light and dark: the projects opened lately with those saved to the
// cloud marked, and the cloud projects not on this computer listed with them (a cloud icon), found by the search too,
// then a cloud project's menu with its link. Against a running `moga serve` whose MOGA_HUB_URL is
// `node scripts/hub-local.ts --sign-in-as Vain --projects`, signed in, with one project here saved to the cloud and
// two saved from another MOGA home.
// nsh test --target web test/home-cloud-shots.test.tsx
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`home with cloud projects ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1', 'moga.setup': 'done', 'moga.seen-version': '9.9.9' },
    });
    await app.waitFor('id:launcher', { timeout: 20000 });
    await app.screenshot(out(`home-first-${colorScheme}`));
    await app.waitFor('id:launch-explore', { timeout: 20000 });
    await app.wait(3000);
    await app.screenshot(out(`home-${colorScheme}`));
    await app.type('id:launch-search', '团队');
    await app.wait(800);
    await app.screenshot(out(`home-search-${colorScheme}`));
    await app.type('id:launch-search', '');
    await app.wait(500);
    await app.scroll('id:launcher-scroll', 900);
    await app.wait(1200);
    await app.screenshot(out(`home-shelves-${colorScheme}`));
  }, 90000);
