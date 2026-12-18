// A code layer opened from the preview (a double click on it) plays on its own: the preview draws only it, the play bar
// covers its own start to end, feedback is taken there, and the header's button shows its code instead, then the element again.
// The composition's tab beside it draws the three.js knot, whose page imports its library from the project's media.
// nsh test --target web test/layer-focus-shots.test.tsx, against `moga serve --project examples/code` (a copy).
import { open, test, type App } from 'nsh/test';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/layer-focus/${name}.png`;
/** A double click on the middle of the frame opens what is drawn there in its tab. */
const openAtMiddle = async (app: App) => {
  await app.drag('id:inspector', { x: 0, y: 0 });
  await app.drag('id:inspector', { x: 0, y: 0 });
  await app.wait(400);
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`a code layer opens on its own preview and play bar (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.clear('id:clock');
    await app.type('id:clock', '6');
    await app.submit('id:clock');
    await app.wait(1500);
    await app.screenshot(out(`before-${colorScheme}`));
    // at 6 s the particles' burst fills the middle of the frame
    await openAtMiddle(app);
    // the element plays: no code
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    if (app.shows('id:doc-stage')) throw new Error('a code layer opened on its code');
    await app.waitFor('id:header-more-preview', { timeout: 5000 });
    // a moment in the middle of its stretch
    await app.clear('id:clock');
    await app.type('id:clock', '6');
    await app.submit('id:clock');
    await app.wait(1500);
    await app.screenshot(out(`preview-${colorScheme}`));
    // picked on its own preview, a stretch of it set on the toolbar's bar takes a comment, as on the composition's
    await app.drag('id:inspector', { x: 0, y: 0 });
    await openWords(app, 5000);
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await app.press('id:toolbar-range-add-end');
    await app.waitFor('id:toolbar-range-to', { timeout: 5000 });
    await app.drag('id:toolbar-range-to', { x: -60 });
    await app.wait(600);
    await app.screenshot(out(`range-${colorScheme}`));
    // the header's button shows the code, and again the element
    await app.press('id:header-more-preview');
    await app.press('id:layer-source');
    await app.waitFor('id:doc-stage', { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`code-${colorScheme}`));
    // back to the element: a new stage page, which draws it alone again (it drew the whole composition, title and
    // all, when the stage was taken for the page before it)
    await app.press('id:header-more-preview');
    await app.press('id:layer-source');
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.wait(1500);
    await app.screenshot(out(`back-${colorScheme}`));
    // tabs side by side in the preview's header: the composition's and the element's, each shown whole when picked again
    await app.press('id:tab-handle-composition-code');
    await app.waitUntil(() => !app.shows('id:layer-source'), { timeout: 10000 });
    await app.clear('id:clock');
    await app.type('id:clock', '2');
    await app.submit('id:clock');
    await app.wait(2000);
    await app.screenshot(out(`composition-${colorScheme}`));
    await app.press('id:tab-handle-doc-layer:code#particles#burst');
    await app.waitFor('id:header-more-preview', { timeout: 10000 });
    await app.wait(1500);
    await app.screenshot(out(`again-${colorScheme}`));
  }, 120000);
