// A track composition's clips and tracks get the layer timeline's tools on the web target (issue 2168, docs/decisions/
// timeline.md §7.1): a clip's right-click menu (split, trims, copy, rename, label, hide, open, delete), a track picked by
// its name, a track's height from its menu, and search that keeps the tracks and dims the clips it does not find.
// Pictures land in out/studio-nsh/timeline-track-tools-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `cut` it opens: nsh test --target web test/timeline-track-tools.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a track composition's clips and tracks have menus, picking and heights (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:rail-timeline', { timeout: 30000 });
    await app.wait(4000);
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'cut');
    await app.waitFor('id:palette-row-composition:cut', { timeout: 5000 });
    await app.press('id:palette-row-composition:cut');
    await app.wait(1500);
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-v2/title', { timeout: 10000 });
    await app.wait(600);

    // a clip's menu: the layer timeline's entries, and ripple delete on a track
    await app.rightClick('id:timeline-clip-v2/title');
    await app.waitFor('id:menu-clip-split-v2/title', { timeout: 5000 });
    for (const entry of ['trim-head', 'trim-tail', 'copy', 'duplicate', 'rename', 'label', 'hide', 'ripple-delete', 'delete'])
      expect(app.shows(`id:menu-clip-${entry}-v2/title`)).toBe(true);
    await app.screenshot(out(`timeline-track-tools-clip-menu-${colorScheme}`));

    // hide: the clip stays where it is, and its menu then offers to show it
    await app.press('id:menu-clip-hide-v2/title');
    await app.wait(1500);
    expect(app.shows('id:timeline-clip-v2/title')).toBe(true);
    await app.rightClick('id:timeline-clip-v2/title');
    await app.waitFor('id:menu-clip-show-v2/title', { timeout: 5000 });
    await app.press('id:menu-clip-show-v2/title');
    await app.wait(1500);

    // a track's name picks the track
    await app.press('id:timeline-name-v1');
    await app.wait(500);

    // a track's height from its menu: large (64 px, a track's own) to medium (32 px) and back
    const lane = app.layout('id:timeline-head-row-v2')!.height;
    expect(Math.abs(lane - 64)).toBeLessThan(2);
    await app.rightClick('id:timeline-head-row-v2');
    await app.waitFor('id:menu-timeline-height-v2', { timeout: 5000 });
    await app.hover('id:menu-timeline-height-v2');
    await app.keyboard.press('arrowright');
    await app.waitFor('id:menu-timeline-height-medium-v2', { timeout: 5000 });
    await app.press('id:menu-timeline-height-medium-v2');
    await app.wait(800);
    expect(Math.abs(app.layout('id:timeline-head-row-v2')!.height - 32)).toBeLessThan(2);
    expect(Math.abs(app.layout('id:timeline-clip-v2/title')!.height - app.layout('id:timeline-head-row-v2')!.height)).toBeLessThan(lane / 2);
    await app.screenshot(out(`timeline-track-tools-picked-${colorScheme}`));

    // search keeps every track, the clips it does not find dimmed
    if (!app.shows('id:timeline-search')) await app.press('id:timeline-search-button');
    await app.type('id:timeline-search', 'title');
    await app.wait(800);
    for (const row of ['v1', 'v2', 'v3']) expect(app.shows(`id:timeline-row-${row}`)).toBe(true);
    expect(app.shows('id:timeline-clip-v1/shot-a')).toBe(true);
    await app.screenshot(out(`timeline-track-tools-search-${colorScheme}`));

    // the height back to large, kept per device
    await app.rightClick('id:timeline-head-row-v2');
    await app.hover('id:menu-timeline-height-v2');
    await app.keyboard.press('arrowright');
    await app.waitFor('id:menu-timeline-height-large-v2', { timeout: 5000 });
    await app.press('id:menu-timeline-height-large-v2');
    await app.wait(800);
    expect(Math.abs(app.layout('id:timeline-head-row-v2')!.height - lane)).toBeLessThan(2);
  }, 120000);
