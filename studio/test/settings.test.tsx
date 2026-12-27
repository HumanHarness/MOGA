// Settings is a screen of its own over the panels: sections down the left, a page on the right. Its colour scheme is
// one of M3 Expressive's seed colours in one of its variants, and the whole window follows it.
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of THEMES)
  test(`settings over the panels, and a colour scheme of one's own (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      storage: { 'moga.settings': ZH },
    });
    await app.staged({ timeout: 20000 });
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-screen');
    // it takes everything right of the rail
    const screen = app.layout('id:settings-screen')!,
      area = app.layout('id:layout')!;
    expect(screen.width).toBe(area.width);
    await app.wait(500);
    await app.screenshot(out(`settings-${colorScheme}`));
    // a seed colour and a variant: the window's tokens change with them
    await app.press('id:scheme-forest-green');
    await app.press('id:segment-vibrant');
    await app.wait(500);
    await app.screenshot(out(`settings-scheme-${colorScheme}`));
    // 通用: the Studio's language, the preview's, and the rest set once
    await app.press('id:settings-nav-general');
    await app.waitFor('id:settings-ui-lang');
    await app.wait(300);
    await app.screenshot(out(`settings-general-${colorScheme}`));
    // the sections: each its own page
    await app.press('id:settings-nav-keys');
    await app.waitFor('id:key-play');
    // a rail switch goes back to the panels, as they were
    await app.press('id:rail-chat');
    await app.waitFor('id:panel-chat');
    expect(app.shows('id:settings-screen')).toBe(false);
    await app.wait(500);
    await app.screenshot(out(`scheme-panels-${colorScheme}`));
  }, 60000);

test('a press on a section is kept while the project is read again under it', async () => {
  const app = await open('./settings-entry.tsx', { locale: 'zh-CN', width: 1440, height: 900, storage: { 'moga.settings': ZH } });
  await app.staged({ timeout: 20000 });
  await app.press('id:rail-settings');
  await app.waitFor('id:settings-screen');
  await app.dragAndHold('id:settings-nav-panels', { x: 0, y: 0 }, { hold: 50 });
  await app.keyboard.press('f6');
  await app.drop();
  await app.waitFor('id:preset-simple', { timeout: 5000 });
}, 60000);

test('a press on a layout is kept while the project is read again under it', async () => {
  const app = await open('./settings-entry.tsx', { locale: 'zh-CN', width: 1440, height: 900, storage: { 'moga.settings': ZH } });
  await app.staged({ timeout: 20000 });
  await app.press('id:rail-settings');
  await app.press('id:settings-nav-panels');
  await app.waitFor('id:preset-pro');
  await app.dragAndHold('id:preset-pro', { x: 0, y: 0 }, { hold: 50 });
  await app.keyboard.press('f6');
  await app.drop();
  await app.press('id:settings-close');
  await app.waitFor('id:panel-timeline', { timeout: 5000 });
}, 90000);
