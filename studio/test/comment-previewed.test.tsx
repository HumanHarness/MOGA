// 批注 (the button right of the play bar) is about what the tab in front shows, as one whole, at the playhead
// (docs/decisions/studio.md#comment-previewed): the composition at its root, the nested composition in its own tab (an
// inline one too). It never picks anything: what was picked stays picked (its box stays on the frame), and
// the note names only that object at that time. Esc closes it back to the pick.
// nsh test --target web test/comment-previewed.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { said as find } from './said';
import { quiet } from './place';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN', send: 'enter' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
type App = Awaited<ReturnType<typeof open>>;
// the seeded project keeps every note: each run's words are its own
const RUN = Date.now().toString(36);

async function at(app: App, t: number) {
  await quiet(app);
  await app.clear('id:clock');
  await app.type('id:clock', String(t));
  await app.submit('id:clock');
  await app.wait(400);
}
/** 批注, a note kept (Alt+Enter: noted and quoted, not sent), then opened from the play bar's row: the line under its words says
 * when it is and what it is about ("1.20 s · f36", then the element or nested composition, if any). */
async function comment(app: App, text: string, shot: string) {
  await app.press('id:comment-frame');
  await openWords(app);
  await app.waitFor('id:toolbar-range', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out(shot));
  await app.type('id:toolbar-draft', text);
  await app.keyboard.press('enter');
  // kept: the toolbar says so (its card on the play bar's row is opened, and found, once the toolbar is gone: `said`)
  await app.wait(1000);
  return app.texts();
}
/** What the note's card says of it: its moment and what it is about. */
async function said(app: App, text: string) {
  await app.press(await find(app, text));
  await app.waitFor('id:said-card', { timeout: 5000 });
  await app.wait(300);
  const line = app.texts().find((t) => /^\d+\.\d\d s · f\d+/.test(t)) ?? '';
  await app.press('id:said-close');
  return line;
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`批注 cites what the tab shows, whole, and leaves the pick alone (${colorScheme})`, async () => {
    const app = await open('./elements-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      // the toolbar kept at the window's top right, off the play bar and the element list
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.toolbar-at': JSON.stringify({ x: 4000, b: 4000 }) },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.waitFor('id:element-row-intro', { timeout: 20000 });

    // the root: something picked first (the headline, under the frame's middle at 1.2 s)
    await at(app, 1.2);
    await app.drag('id:inspector', { x: 0, y: 0 });
    await app.waitFor('id:picked-box-headline', { timeout: 5000 });
    const rootText = `整片太暗 ${colorScheme} ${RUN}`;
    const shown = await comment(app, rootText, `comment-previewed-root-${colorScheme}`);
    // the toolbar was about the whole film (its chip: teaser), the pick still on the frame
    expect(shown.includes('teaser')).toBe(true);
    expect(app.shows('id:picked-box-headline')).toBe(true);
    // Esc closes 批注's toolbar: back to the pick, as it was
    await app.keyboard.press('escape');
    await app.waitFor('id:toolbar-selected-headline', { timeout: 3000 });
    expect(app.shows('id:level-composition')).toBe(false);
    expect(app.shows('id:picked-box-headline')).toBe(true);
    await app.keyboard.press('escape');
    await app.waitUntil(() => !app.shows('id:selection-toolbar'), { timeout: 3000 });
    // the note: at 1.2 s, about no element (the whole composition)
    expect(await said(app, rootText)).toBe('1.20 s · f36');

    // a nested composition in its own tab: about it whole, on the teaser's clock (its own: t less its start)
    await app.press('id:element-open-intro');
    await app.waitFor('id:tab-doc-layer:teaser##intro', { timeout: 5000 });
    await app.wait(1500);
    await at(app, 1);
    const nestedText = `片头节奏慢 ${colorScheme} ${RUN}`;
    const inTab = await comment(app, nestedText, `comment-previewed-nested-${colorScheme}`);
    // 合成 intro: the nested composition, one whole
    expect(inTab.includes('intro')).toBe(true);
    await app.keyboard.press('escape');
    await app.wait(300);
    const nested = await said(app, nestedText);
    expect(nested.startsWith('1.00 s · f30')).toBe(true);
    expect(nested.includes('intro')).toBe(true);

    // a nested composition in its own tab (its row's right-click menu opens it, as a double click does): that composition
    // alone. Only a composition opens; a shape's menu has no 打开 (docs/decisions/studio.md#only-compositions-open). The
    // demo composition (elements-entry.tsx, F6) has an inline one, demo-inner, from 1 s to 3 s
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:element-row-demo-card', { timeout: 15000 });
      await app.wait(2000);
      await app.rightClick('id:element-row-demo-card');
      await app.waitFor('id:menu-delete', { timeout: 3000 });
      expect(app.shows('id:menu-open')).toBe(false);
      await app.keyboard.press('escape');
      await app.wait(300);
      await app.keyboard.press('escape');
      await app.rightClick('id:element-row-demo-inner');
      await app.waitFor('id:menu-open', { timeout: 3000 });
      await app.press('id:menu-open');
      await app.waitFor('id:tab-doc-layer:list-demo##demo-inner', { timeout: 5000 });
      await app.keyboard.press('escape');
      await app.wait(1500);
      await at(app, 2);
      const elementText = `卡片圆角太大 ${colorScheme} ${RUN}`;
      const ofElement = await comment(app, elementText, `comment-previewed-element-${colorScheme}`);
      expect(ofElement.includes('demo-inner')).toBe(true);
      await app.keyboard.press('escape');
      await app.wait(300);
      const element = await said(app, elementText);
      expect(element.startsWith('2.00 s · f60')).toBe(true);
      expect(element.includes('demo-inner')).toBe(true);
    } finally {
      await app.keyboard.press('escape');
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 120000);
