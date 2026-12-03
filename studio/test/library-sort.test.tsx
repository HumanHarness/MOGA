// The library's order (排序 in the filter menu: kind, name, duration, created, modified, either way round), and an
// item opened from the library showing the preview when it was closed. Light and dark.
import { expect, open, test } from 'nsh/test';
import { closePanel, libraryBesideChat, pickFilter } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/library-sort/${process.env.SHOT_PREFIX ?? 'after'}-${name}.png`;
const AFTER = (process.env.SHOT_PREFIX ?? 'after') === 'after';

for (const colorScheme of ['light', 'dark'] as const)
  test(`library order ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await libraryBesideChat(app);
    await pickFilter(app, 'kind-asset');
    await pickFilter(app, 'media-audio');
    await app.wait(800);
    await app.press('id:library-filter');
    await app.waitFor('id:library-filters');
    await app.wait(400);
    if (!AFTER) {
      await app.screenshot(out(`menu-${colorScheme}`));
      return;
    }
    await app.press('id:sort-duration');
    await app.waitFor('id:order-desc');
    await app.press('id:order-desc');
    await app.wait(800);
    await app.screenshot(out(`menu-${colorScheme}`));
    await app.keyboard.press('escape');
    await app.wait(500);
    expect(app.shows('id:active-sort')).toBe(true);
    // the longest sound first
    const y = (n: string) => app.layout(`id:row-media-media/sounds/voice-${n}.wav`)!.y;
    expect(y('45') < y('12') && y('12') < y('3')).toBe(true);
    await app.screenshot(out(`list-${colorScheme}`));
    // with the preview closed, a double click on an item shows it again with that item in front
    await closePanel(app, 'preview');
    expect(app.shows('id:panel-preview')).toBe(false);
    await app.click('id:item-media-media/sounds/voice-12.wav', { clickCount: 2 });
    await app.waitFor('id:panel-preview', { timeout: 5000 });
    await app.wait(600);
    await app.screenshot(out(`opened-${colorScheme}`));
    // back to the project's own order
    await app.press('label:移除 时长');
    await app.wait(300);
    expect(app.shows('id:active-sort')).toBe(false);
  }, 120000);
