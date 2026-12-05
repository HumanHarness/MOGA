// Publishing a library item that is not a component, light and dark (features/assets-actions.ts, publish-pick.ts): a
// project skill's menu offers 发布到素材市场…, signed out it asks to sign in, then the dialog starts from the skill (its
// name, title and description) and publishes it as a bundle of that one item; a picture whose name a package cannot
// carry says why it stays. Several picked, and which kinds offer
// it: publish-items-menu.test.tsx (holding Shift runs headless only). Against a running `moga serve --project <a copy of examples/components with
// skills/score-kit, lint/big-numbers.ts, media/cover.webp and media/封面图.webp>` whose MOGA_HUB_URL is `pnpm hub:local --sign-in-as Vain`.
// nsh test --target web test/publish-items.test.tsx
import { expect, open, test } from 'nsh/test';
import { pickFilter } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const PUBLISH = '发布到素材市场…';

for (const colorScheme of ['light', 'dark'] as const)
  test(`publish a skill ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-library');
    await app.waitFor('id:item-skill-score-kit', { timeout: 15000 });
    // one skill: its menu offers it, signed out or not
    await app.rightClick('id:item-skill-score-kit');
    await app.wait(400);
    await app.screenshot(out(`publish-items-menu-${colorScheme}`));
    await app.keyboard.press('Escape');
    await app.rightClick('id:item-skill-score-kit');
    await app.wait(300);
    await app.press(`text:${PUBLISH}`);

    // signed out: sign in first, then the dialog with what goes in and what stays
    await app.waitFor('id:sign-in-dialog', { timeout: 5000 });
    await app.press('id:sign-in-go');
    await app.waitFor('id:publish-dialog', { timeout: 15000 });
    await app.waitFor('text:1 技能', { timeout: 10000 });
    // started from the skill: its name and description
    expect(app.shows('text:Put a stat tile on every card')).toBe(true);
    await app.wait(400);
    await app.screenshot(out(`publish-items-dialog-${colorScheme}`));
    await app.press('id:publish-go');
    await app.waitUntil(() => !app.shows('id:publish-dialog'), { timeout: 60000 });

    // a picture the format cannot name: the dialog says why it stays, and 发布 waits
    await app.rightClick('id:item-media-media/封面图.webp');
    await app.wait(300);
    await app.press(`text:${PUBLISH}`);
    await app.waitFor('id:publish-skipped', { timeout: 10000 });
    expect(app.texts().some((t) => t.startsWith('不包含（素材包里的媒体文件名') && t.endsWith('封面图.webp'))).toBe(true);
    await app.wait(400);
    await app.screenshot(out(`publish-items-left-out-${colorScheme}`));
    await app.press('text:取消');
    await pickFilter(app, 'scope-online');
    await pickFilter(app, 'scope-online');
    await app.press('id:account-manage');
    await app.waitFor('id:account-page', { timeout: 5000 });
    await app.press('id:account-page-sign-out');
    await app.waitFor('id:account-page-sign-in', { timeout: 5000 });
  }, 150000);

for (const colorScheme of ['light', 'dark'] as const)
  test(`publish a composition ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-library');
    await app.waitFor('id:item-composition-showcase', { timeout: 15000 });
    await app.rightClick('id:item-composition-showcase');
    await app.wait(400);
    await app.screenshot(out(`publish-composition-menu-${colorScheme}`));
    await app.press(`text:${PUBLISH}`);
    await app.waitFor('id:sign-in-dialog', { timeout: 5000 });
    await app.press('id:sign-in-go');
    // the composition with the components it draws, said as coming along
    await app.waitFor('id:publish-brought', { timeout: 15000 });
    expect(app.texts().some((t) => t.startsWith('合成要用，一起带上：') && t.includes('stat-tile'))).toBe(true);
    await app.wait(400);
    await app.screenshot(out(`publish-composition-dialog-${colorScheme}`));
    await app.press('text:取消');
    await pickFilter(app, 'scope-online');
    await app.press('id:account-manage');
    await app.waitFor('id:account-page', { timeout: 5000 });
    await app.press('id:account-page-sign-out');
    await app.waitFor('id:account-page-sign-in', { timeout: 5000 });
  }, 150000);
