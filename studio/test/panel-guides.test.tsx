// Every panel's own guide: hovering the panel's tab fades in an ⓘ beside it, and pressing it plays the guide on the
// real panel. The library's demo rows show only while the guide plays and are never saved.
// Against `moga serve` on its default port with the demo project (scripts/studio-seed.ts).
// nsh test --target web test/panel-guides.test.tsx
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/panel-guides/${name}.png`;
const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const)
  test(`panel guides (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
      },
    });
    await app.waitFor('id:rail-library', { timeout: 20000 });
    const shot = (name: string) => app.screenshot(out(`${name}-${colorScheme}`));

    // the library: no ⓘ until the pointer is over its tab
    await app.press('id:rail-library');
    await app.waitFor('id:library-drop', { timeout: 10000 });
    expect(app.count('id:panel-guide-library')).toBe(0);
    await app.hover('id:handle-library');
    await app.waitFor('id:panel-guide-library', { timeout: 3000 });
    await app.wait(400);
    await shot('1-hover-info');

    await app.press('id:panel-guide-library');
    // the demo rows come in and the search is typed
    await app.waitFor('id:card-composition-guide-demo-teaser', { timeout: 10000 });
    await app.waitUntil(() => (app.value('id:browse-search') ?? '').length >= 2, { timeout: 15000 });
    await app.wait(600);
    await shot('2-library-find');
    // Shift-click picks a second row: the bar for several shows
    await app.waitFor('id:picked-bar', { timeout: 40000 });
    await app.wait(300);
    await shot('3-library-pick');
    await app.waitFor('id:guide-finish', { timeout: 40000 });
    await shot('4-library-done');
    await app.press('id:guide-finish');
    // the demo rows are gone, and the view and search are as they were
    await app.wait(300);
    expect(app.count('id:card-composition-guide-demo-teaser')).toBe(0);
    expect(app.count('id:item-composition-guide-demo-teaser')).toBe(0);
    expect(app.value('id:browse-search') ?? '').toBe('');

    // the timeline: a pinch, drawn as two fingertips, zooms the lanes
    await app.hover('id:handle-timeline');
    await app.press('id:panel-guide-timeline');
    await app.waitFor('id:guide-fingers', { timeout: 30000 });
    await app.wait(900);
    await shot('5-timeline-pinch');
    await app.waitFor('id:guide-finish', { timeout: 60000 });
    await app.press('id:guide-finish');

    // the preview: two fingers sideways run through the film
    await app.hover('id:handle-preview');
    await app.press('id:panel-guide-preview');
    await app.waitFor('id:guide-fingers', { timeout: 20000 });
    await app.wait(900);
    await shot('6-preview-swipe');
    await app.waitFor('id:guide-finish', { timeout: 60000 });
    await shot('7-preview-done');
    await app.press('id:guide-finish');
  }, 240000);
