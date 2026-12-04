// Which library items offer 发布到素材市场… in their menu (features/assets-actions.ts publishEntry, publish-pick.ts): every
// kind a bundle carries (a project component, a skill, a code rule, a picture) does; a composition alone and MOGA's own
// skills do not; a composition picked with a skill does, for the skill. A skill, two pictures and a composition picked
// publish as one bundle of the skill and the picture a package can name, the dialog saying why the rest stays. nsh test
// test/publish-items-menu.test.tsx (headless: the desktop's own menu, and Shift held to pick several), against the
// server publish-items.test.tsx names.
import { expect, open, test } from 'nsh/test';
import { pickFilter } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const PUBLISH = '发布到素材市场…';

test('every kind a bundle carries offers publishing from its own menu', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    platform: 'macos',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
  });
  await app.waitFor('id:stage', { timeout: 20000 });
  await app.press('id:rail-library');
  await app.waitFor('id:item-component-stat-tile', { timeout: 15000 });
  const offers = async (id: string) => {
    await app.rightClick(id);
    const has = (app.menu() ?? []).some((m) => m.label === PUBLISH);
    await app.closeMenu();
    return has;
  };
  expect(await offers('id:item-component-stat-tile')).toBe(true);
  expect(await offers('id:item-skill-score-kit')).toBe(true);
  expect(await offers('id:item-rule-big-numbers')).toBe(true);
  expect(await offers('id:item-media-media/封面图.webp')).toBe(true);
  expect(await offers('id:item-composition-showcase')).toBe(false);
  expect(await offers('id:item-skill-brief')).toBe(false);
  // a composition picked with a skill: the bundle takes the skill and says why the composition stays
  await app.press('id:item-composition-showcase');
  await app.keyboard.down('shift');
  await app.press('id:item-skill-score-kit');
  await app.keyboard.up('shift');
  expect(await offers('id:item-skill-score-kit')).toBe(true);
}, 60000);

test('several picked publish as one bundle of what a bundle carries, saying what stays and why', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    platform: 'macos',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
  });
  await app.waitFor('id:stage', { timeout: 20000 });
  await app.press('id:rail-library');
  await app.waitFor('id:item-skill-score-kit', { timeout: 15000 });
  await app.press('id:item-skill-score-kit');
  await app.keyboard.down('shift');
  await app.press('id:item-media-media/cover.webp');
  await app.press('id:item-media-media/封面图.webp');
  await app.press('id:item-composition-showcase');
  await app.keyboard.up('shift');
  await app.rightClick('id:item-skill-score-kit');
  await app.chooseMenuItem(PUBLISH);
  await app.waitFor('id:sign-in-dialog', { timeout: 5000 });
  await app.press('id:sign-in-go');
  await app.waitFor('id:publish-dialog', { timeout: 15000 });
  await app.waitFor('id:publish-skipped', { timeout: 10000 });
  expect(app.shows('text:1 技能 · 1 素材')).toBe(true);
  expect(app.texts().some((t) => t.startsWith('不包含（合成随工程一起发布') && t.endsWith('showcase'))).toBe(true);
  expect(app.texts().some((t) => t.startsWith('不包含（素材包里的媒体文件名') && t.endsWith('封面图.webp'))).toBe(true);
  // named after what goes in, not the composition that stays
  expect(app.shows('text:发布 cover.webp 及另外 2 项')).toBe(true);
  await app.press('id:publish-go');
  await app.waitUntil(() => !app.shows('id:publish-dialog'), { timeout: 60000 });
  await pickFilter(app, 'scope-online');
  await app.press('id:account-manage');
  await app.waitFor('id:account-page', { timeout: 5000 });
  await app.press('id:account-page-sign-out');
  await app.waitFor('id:account-page-sign-in', { timeout: 5000 });
}, 120000);
