// The palette (Ctrl/⌘+K): it finds assets, compositions, panels and Settings' pages, grouped; the arrows move the
// highlight, Enter opens an asset in a preview tab and Shift+Enter puts it into the message: at the composer's caret when
// it had the focus, else at the end. Against a running
// `moga serve` on the demo project (node scripts/studio-seed.ts); pictures in out/studio-nsh/palette-*.png.
import { expect, open, test, type App } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const chips = 'id:composer >> id:draft-chip';
// the composer's words as the tests read them: a chip is one object replacement character
const CHIP = '￼';
const says = (app: App, words: string) => app.waitUntil(() => app.texts().includes(words), { timeout: 5000 });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

/** Opens the palette by its keys, finds the composition teaser and puts it into the message. */
async function cite(app: App) {
  await app.keyboard.press('mod+k');
  await app.waitFor('id:palette', { timeout: 3000 });
  await app.type('id:palette-input', 'teaser');
  await app.waitFor('id:palette-row-composition:teaser', { timeout: 5000 });
  await app.keyboard.press('shift+enter');
  await app.waitUntil(() => !app.shows('id:palette'), { timeout: 3000 });
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`the palette finds, opens and quotes (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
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
    await cite(app);
    await app.waitFor(chips, { timeout: 5000 });

    // the composer has the focus now, and the shortcut still opens the palette; Escape closes it
    await app.keyboard.press('mod+k');
    await app.waitFor('id:palette', { timeout: 3000 });
    await app.keyboard.press('escape');
    await app.wait(300);
    expect(app.shows('id:palette')).toBe(false);
  }, 120000);

// "hello world" with the caret put after "hello", then a reference cited
for (const colorScheme of ['light', 'dark'] as const)
  for (const at of ['caret', 'end'] as const)
    test(`a reference goes in at the ${at} (${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        width: 1440,
        height: 900,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
      });
      await app.waitFor('id:stage-ready', { timeout: 20000 });
      await app.type('id:composer', 'hello world');
      await says(app, 'hello world');
      for (let i = 0; i < ' world'.length; i++) await app.keyboard.press('left');
      // a click on the preview (it hears the mouse, not presses) takes the focus from the composer
      if (at === 'end') await app.drag('id:inspector', { x: 1 });
      await cite(app);
      await app.waitFor(chips, { timeout: 5000 });
      const cited = (typed: string) => (at === 'caret' ? `hello${CHIP} ${typed} world` : `hello world${CHIP} ${typed}`);
      await says(app, cited(''));
      expect(app.count(chips)).toBe(1);
      // the composer has the focus: the next key goes in right after the chip
      await app.keyboard.press('x');
      await says(app, cited('x'));
      await app.screenshot(out(`palette-cited-${at}-${colorScheme}`));
    }, 60000);
