// The palette's grid (the default): what it finds as the library's cards with their pictures, the arrows moving in two
// directions, grid or list kept on this computer, and a picture drawn only once its card comes near the screen.
// Against a running `moga serve` on the demo project (node scripts/studio-seed.ts); pictures in out/studio-nsh/.
import { expect, open, test, type App } from 'nsh/test';

const storage = { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off' };
const options = { locale: 'zh-CN', width: 1440, height: 900, network: 'live' as const };
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const fill = (app: App, key: string) => app.viewStyle(`id:palette-row-${key}`)?.backgroundColor;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the palette's grid: cards with pictures, arrows in two directions, grid or list kept (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { ...options, colorScheme, storage });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.keyboard.press('mod+k');
    // the grid at first, a composition's card with its picture
    await app.waitFor('id:palette-grid', { timeout: 3000 });
    await app.waitFor('id:palette-cover-composition:teaser-slash', { timeout: 5000 });
    await app.wait(1500);
    await app.screenshot(out(`palette-grid-empty-${colorScheme}`));

    // 素材: components, videos, then media, four to a line. The last line is far below: its pictures are not drawn yet
    await app.press('id:palette-kind-asset');
    await app.waitFor('id:palette-row-component:m3e-button', { timeout: 3000 });
    expect(app.shows('id:palette-row-media:media/violet.webp')).toBe(true);
    expect(app.shows('id:palette-cover-media:media/violet.webp')).toBe(false);
    const on = fill(app, 'component:m3e-button');
    // right: the next card; down: the card below it; left, up: back to the first
    await app.keyboard.press('right');
    expect(fill(app, 'component:m3e-chip')).toBe(on);
    expect(fill(app, 'component:m3e-button')).not.toBe(on);
    await app.keyboard.press('down');
    expect(fill(app, 'component:m3e-shape')).toBe(on);
    await app.keyboard.press('left');
    expect(fill(app, 'component:m3e-loading-indicator')).toBe(on);
    await app.keyboard.press('up');
    expect(fill(app, 'component:m3e-button')).toBe(on);
    // down to the last line: it comes on screen, and its pictures with it
    for (let i = 0; i < 5; i++) await app.keyboard.press('down');
    expect(fill(app, 'media:media/vignette.webp')).toBe(on);
    await app.waitFor('id:palette-cover-media:media/violet.webp', { timeout: 3000 });
    // Enter opens what is highlighted (one line up, a picture)
    await app.keyboard.press('up');
    expect(fill(app, 'media:media/cyan.webp')).toBe(on);
    await app.keyboard.press('enter');
    await app.waitUntil(() => !app.shows('id:palette'), { timeout: 3000 });
    await app.waitFor('id:tab-media-media/cyan.webp', { timeout: 5000 });

    // typed: still cards, found as before
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'aurora');
    await app.waitFor('id:palette-row-media:media/aurora.webp', { timeout: 5000 });
    await app.waitFor('id:palette-cover-media:media/aurora.webp', { timeout: 3000 });
    await app.wait(1500);
    await app.screenshot(out(`palette-grid-typed-${colorScheme}`));

    // the list: a row per thing, its picture at its end; kept on this computer, for the next time and the next run
    await app.press('id:palette-view-list');
    await app.waitFor('id:palette-list', { timeout: 3000 });
    await app.waitFor('id:palette-thumb-media:media/aurora.webp', { timeout: 3000 });
    expect(app.storage()['moga.palette-view']).toBe('list');
    await app.wait(1000);
    await app.screenshot(out(`palette-list-typed-${colorScheme}`));
    await app.keyboard.press('escape');
    await app.keyboard.press('mod+k');
    await app.waitFor('id:palette-list', { timeout: 3000 });
    expect(app.shows('id:palette-grid')).toBe(false);
    const again = await open('../App.tsx', { ...options, colorScheme, storage: { ...storage, 'moga.palette-view': 'list' } });
    await again.waitFor('id:stage-ready', { timeout: 20000 });
    await again.keyboard.press('mod+k');
    await again.waitFor('id:palette-list', { timeout: 3000 });
  }, 120000);
