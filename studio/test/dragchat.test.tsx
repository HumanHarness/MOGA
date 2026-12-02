// Panels side by side, and dragging from the library into the conversation: the library in a column beside the
// conversation, drag a row onto the composer, and it is referenced there as @ would.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });
import { libraryBesideChat } from './place';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`drag into chat ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await libraryBesideChat(app);
    await app.waitFor('id:composer');
    await app.waitFor('id:row-asset-botCard');
    expect(app.shows('id:panel-library') && app.shows('id:panel-chat')).toBe(true);
    const from = app.layout('id:item-asset-botCard')!,
      to = app.layout('id:composer')!;
    const by = { x: to.x + to.width / 2 - (from.x + from.width / 2), y: to.y + to.height / 2 - (from.y + from.height / 2) };
    await app.drag('id:item-asset-botCard', by);
    await app.waitFor('id:composer >> label:引用 botCard', { timeout: 5000 });
    await app.screenshot(out(`drag-chat-${colorScheme}`));
    // put the library away again
    await app.rightClick('id:handle-library');
    await app.press('id:close-library');
  }, 90000);
