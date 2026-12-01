// The palette (Ctrl/⌘+K): it finds assets, compositions, panels and Settings' pages, grouped; the arrows move the
// highlight, Enter opens an asset in a preview tab and Shift+Enter puts it into the message. Against a running
// `moga serve` on the demo project (node scripts/studio-seed.ts); pictures in out/studio-nsh/palette-*.png.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the palette finds, opens and quotes (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });

    // the rail's search and the shortcut both open it; empty, it lists a bit of everything, grouped
    await app.keyboard.press('mod+k');
    await app.waitFor('id:palette', { timeout: 3000 });
    await app.waitFor('id:palette-row-panel:chat', { timeout: 5000 });
    await app.screenshot(out(`palette-empty-${colorScheme}`));

    // pinyin initials find a Settings page (快捷键: kjj) and a panel (时间线: sjx)
    await app.type('id:palette-input', 'kjj');
    await app.waitFor('id:palette-row-settings:keys', { timeout: 3000 });
    await app.clear('id:palette-input');
    await app.type('id:palette-input', 'sjx');
    await app.waitFor('id:palette-row-panel:timeline', { timeout: 3000 });

    // an asset by name: the arrows move, Enter opens it in a preview tab
    await app.clear('id:palette-input');
    await app.type('id:palette-input', 'card');
    await app.waitFor('id:palette-row-asset:botCard', { timeout: 5000 });
    await app.screenshot(out(`palette-results-${colorScheme}`));
    // cardLabel comes first; the arrows take the highlight to botCard (down past it and back up to check both ways)
    const rows = () => app.texts().filter((t) => t === 'cardLabel' || t === 'botCard');
    const down = rows()[0] === 'botCard' ? 0 : 1;
    for (let i = 0; i < down + 1; i++) await app.keyboard.press('down');
    await app.keyboard.press('up');
    await app.keyboard.press('enter');
    await app.waitUntil(() => !app.shows('id:palette'), { timeout: 3000 });
    await app.waitFor('id:tab-asset-botCard', { timeout: 5000 });
    expect(app.shows('id:tab-asset-cardLabel')).toBe(false);
    await app.screenshot(out(`palette-opened-${colorScheme}`));

    // Shift+Enter puts it into the message being written instead
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'teaser');
    await app.waitFor('id:palette-row-composition:teaser', { timeout: 5000 });
    await app.keyboard.press('shift+enter');
    await app.waitUntil(() => !app.shows('id:palette'), { timeout: 3000 });
    await app.waitFor('id:draft-chip', { timeout: 5000 });
    await app.screenshot(out(`palette-cited-${colorScheme}`));

    // Escape closes it
    await app.keyboard.press('mod+k');
    await app.waitFor('id:palette', { timeout: 3000 });
    await app.keyboard.press('escape');
    await app.wait(300);
    expect(app.shows('id:palette')).toBe(false);
  }, 120000);
