// Which library items offer 发布到素材市场… in their menu (features/assets-actions.ts publishEntry, publish-pick.ts): every
// kind a bundle carries (a composition, a project component, a skill, a code rule, a picture) does; MOGA's own skills
// do not. A composition, a skill and two pictures picked publish as one bundle of them and the components the
// composition draws, the dialog saying what comes along and why a picture whose name a package cannot hold stays. nsh test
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
  expect(await offers('id:item-composition-showcase')).toBe(true);
  expect(await offers('id:item-skill-brief')).toBe(false);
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
  // the composition brings the components it draws
  await app.waitFor('id:publish-brought', { timeout: 5000 });
  expect(app.texts().some((t) => t.startsWith('合成要用，一起带上：') && t.includes('stat-tile'))).toBe(true);
  expect(app.texts().some((t) => t.startsWith('不包含（素材包里的媒体文件名') && t.endsWith('封面图.webp'))).toBe(true);
  expect(app.shows('text:发布 Project components in M3E 及另外 3 项')).toBe(true);
  await app.press('id:publish-go');
  await app.waitUntil(() => !app.shows('id:publish-dialog'), { timeout: 60000 });
  await pickFilter(app, 'scope-online');
  await app.press('id:account-manage');
  await app.waitFor('id:account-page', { timeout: 5000 });
  await app.press('id:account-page-sign-out');
  await app.waitFor('id:account-page-sign-in', { timeout: 5000 });
}, 120000);
