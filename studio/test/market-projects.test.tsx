// Projects on the Marketplace, light and dark: the 素材市场 panel's 素材 / 工程 switch, project cards with their covers
// and 打开工程, the 工程 menu's 发布到素材市场（工程包）, its dialog, and a project opened from the Marketplace as a new one.
// Against a running `moga serve --project <a copy of examples/sample>` whose MOGA_HUB_URL is
// `pnpm hub:local --sign-in-as Vain` with project packages published to it (hub_publish --whole_project: tobs-teaser
// from examples/tobs, launch-film from examples/launch). The light run publishes this project; the dark run cancels.
// nsh test --target web test/market-projects.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`market projects ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });

    // the Marketplace opens on 素材: components and bundles, as before
    await app.press('id:rail-market');
    await app.waitFor('id:market-kind', { timeout: 10000 });
    await app.waitFor('id:online-grid', { timeout: 15000 });
    await app.wait(1500);
    await app.screenshot(out(`market-assets-${colorScheme}`));
    expect(app.shows('id:online-open-tobs-teaser')).toBe(false);

    // 工程: whole projects, each with its cover and what it holds
    await app.press('id:market-kind-projects');
    await app.waitFor('id:online-open-tobs-teaser', { timeout: 15000 });
    await app.waitFor('id:online-contents-tobs-teaser', { timeout: 5000 });
    await app.wait(1500);
    await app.screenshot(out(`market-projects-${colorScheme}`));

    // the library's 工程 menu publishes the whole project to the Marketplace, as the 工程 view's button does
    await app.press('id:rail-library');
    await app.waitFor('id:project-menu', { timeout: 15000 });
    await app.press('id:project-menu');
    await app.wait(400);
    await app.screenshot(out(`project-menu-${colorScheme}`));
    await app.press('text:发布到素材市场（工程包）…');
    if (
      await app.waitFor('id:sign-in-dialog', { timeout: 3000 }).then(
        () => true,
        () => false,
      )
    )
      await app.press('id:sign-in-go');
    await app.waitFor('id:publish-dialog', { timeout: 15000 });
    await app.waitFor('id:publish-project', { timeout: 5000 });
    await app.type('id:publish-description', '样例工程，合成和素材都在');
    await app.wait(400);
    await app.screenshot(out(`publish-project-${colorScheme}`));
    // published once (the light run); the dark run shows it on the Marketplace and cancels
    if (colorScheme === 'light') {
      await app.clear('id:publish-name');
      await app.type('id:publish-name', 'moga-sample');
      await app.press('id:publish-go');
    } else await app.press('text:取消');
    await app.waitUntil(() => !app.shows('id:publish-dialog'), { timeout: 60000 });

    // 打开工程: a new project of one's own, opened in this window
    await app.press('id:rail-market');
    await app.press('id:market-kind-projects');
    await app.waitFor('id:online-open-launch-film', { timeout: 15000 });
    await app.press('id:online-open-launch-film');
    await app.waitUntil(() => !app.shows('id:online-open-launch-film') || app.shows('text:发布会开场'), { timeout: 60000 });
    await app.wait(2500);
    await app.screenshot(out(`project-opened-${colorScheme}`));
  }, 180000);
