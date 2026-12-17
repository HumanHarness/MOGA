// Deleting an element from the preview: a right click on its row in the tab column's element list (or on it on the
// frame) picks it and offers 删除 last, in the error colour; it takes the element out of the composition in one change,
// and the snack bar's 撤回 brings it back. Delete (Backspace) does the same to what is picked, and ⌘Z undoes it. A
// double click on a nested composition's row opens it in a tab of its own, as the menu's 打开 does; on any other
// element, it isolates the placement. Desktop and iPad sizes,
// light and dark; pictures land in out/studio-nsh/element-delete-*.png.
// Against a running `moga serve` on its default port: nsh test --target web test/element-delete.test.tsx
import { expect, open, test } from 'nsh/test';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

const stack = (id: string, ...tabs: string[]) => ({ t: 'stack', id, tabs });
/** An iPad's window, the conversation beside the preview. */
const IPAD_LAYOUT = JSON.stringify({ layout: { t: 'split', id: 'root', axis: 'row', kids: [stack('a', 'chat'), stack('b', 'preview')] } });
const SIZES = [
  { name: 'desktop', width: 1440, height: 900, layout: {} },
  { name: 'ipad', width: 1180, height: 820, layout: { 'moga.layout.v2': IPAD_LAYOUT } },
] as const;

for (const size of SIZES)
  for (const colorScheme of ['light', 'dark'] as const)
    test(`delete an element from its right-click menu, and open one with a double click (${size.name}, ${colorScheme})`, async () => {
      const app = await open('./elements-entry.tsx', {
        locale: 'zh-CN',
        width: size.width,
        height: size.height,
        colorScheme,
        network: 'live',
        storage: {
          'moga.ask-analytics': 'off',
          'moga.settings': ZH,
          'moga.launcher': 'off',
          'moga.tabs': JSON.stringify({ width: 240 }),
          ...size.layout,
        },
      });
      const shot = (what: string) => app.screenshot(out(`element-delete-${what}-${size.name}-${colorScheme}`));
      await app.waitFor('id:stage-ready', { timeout: 30000 });
      await app.drag('id:rail-chat', { x: 0, y: 0 });
      await app.keyboard.press('f6');
      // the project is shared with the other tests: the demo composition goes again whatever happens
      try {
        await app.waitFor('id:tab-composition-list-demo', { timeout: 15000 });
        await app.waitFor('id:element-row-demo-card', { timeout: 10000 });
        await app.wait(1500);

        // a right click on a row picks it and offers the preview's menu, 删除 last
        await app.rightClick('id:element-row-demo-card');
        await app.waitFor('id:menu-delete', { timeout: 3000 });
        // the composition menu action is distinct from isolating an element
        expect(app.shows('id:menu-open')).toBe(false);
        expect(app.shows('id:menu-copy-id')).toBe(true);
        await openWords(app);
        expect(app.shows('id:selection-toolbar')).toBe(true);
        await app.wait(300);
        await shot('row-menu');
        await app.press('id:menu-delete');
        // it leaves the composition, the pick with it, and the snack bar offers it back
        await app.waitUntil(() => !app.shows('id:element-row-demo-card'), { timeout: 5000 });
        await app.waitFor('id:notice-action', { timeout: 3000 });
        expect(app.shows('id:selection-toolbar')).toBe(false);
        await app.wait(300);
        await shot('deleted');
        await app.press('id:notice-action');
        await app.waitFor('id:element-row-demo-card', { timeout: 5000 });

        // a nested composition's row: the same menu, about it as a whole
        await app.rightClick('id:element-row-demo-inner');
        await app.waitFor('id:menu-delete', { timeout: 3000 });
        expect(app.shows('id:menu-open')).toBe(true);
        await app.keyboard.press('Escape');
        await app.wait(300);
        await app.keyboard.press('Escape');

        // Delete takes what is picked out; ⌘Z brings it back
        await app.press('id:element-row-demo-swatch');
        await openWords(app, 3000);
        await app.waitFor('id:selection-toolbar', { timeout: 3000 });
        await app.wait(400);
        await app.keyboard.press('Backspace');
        await app.waitUntil(() => !app.shows('id:element-row-demo-swatch'), { timeout: 5000 });
        await app.keyboard.press('mod+z');
        await app.waitFor('id:element-row-demo-swatch', { timeout: 5000 });

        // on the frame too: the element under the pointer, right-clicked, has 删除
        await app.hover('id:inspector');
        await app.waitFor('id:hovered-box', { timeout: 5000 });
        await app.rightClick('id:inspector');
        await app.waitFor('id:menu-delete', { timeout: 3000 });
        await app.wait(300);
        await shot('frame-menu');
        await app.keyboard.press('Escape');
        await app.wait(300);
        await app.keyboard.press('Escape');

        const opened = 'id:tab-doc-layer:list-demo##demo-inner';
        for (let i = 0; i < 3 && !app.shows(opened); i++) {
          await app.wait(600);
          await app.press('id:element-row-demo-inner');
          await app.press('id:element-row-demo-inner');
          await app.wait(1000);
        }
        await app.waitFor(opened, { timeout: 5000 });
        await app.wait(800);
        await shot('opened');
      } finally {
        await app.keyboard.press('f7');
        await app.wait(1500);
      }
    }, 150000);

test('double press isolates a text placement and returning restores the composition', async () => {
  const app = await open('./elements-entry.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: {
      'moga.server': process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790',
      'moga.ask-analytics': 'off',
      'moga.settings': ZH,
      'moga.launcher': 'off',
      'moga.tabs': JSON.stringify({ width: 240 }),
    },
  });
  await app.waitFor('id:stage-ready', { timeout: 30000 });
  await app.keyboard.press('f6');
  try {
    await app.waitFor('id:element-row-demo-caption', { timeout: 15000 });
    // A text element opens on its parent's clock. Its own tab keeps the parent available.
    const caption = 'id:tab-doc-layer:list-demo##demo-caption';
    for (let i = 0; i < 3 && !app.shows(caption); i++) {
      await app.wait(600);
      await app.press('id:element-row-demo-caption');
      await app.press('id:element-row-demo-caption');
      await app.wait(1000);
    }
    await app.waitFor(caption, { timeout: 5000 });
    await app.waitFor('id:param-list', { timeout: 5000 });
    await app.press('id:tab-handle-composition-list-demo');
    await app.waitFor('id:element-row-demo-inner', { timeout: 5000 });

    expect(app.shows('id:param-list')).toBe(false);
  } finally {
    await app.keyboard.press('f7');
    await app.wait(1000);
  }
}, 90000);
