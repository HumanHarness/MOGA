// A code layer opened from the timeline plays on its own: the preview draws only it, the play bar and the timeline cover
// its own start to end, feedback is taken there, and the header's button shows its code instead, then the element again.
// The composition's tab beside it draws the three.js knot, whose page imports its library from the project's media.
// nsh test --target web test/layer-focus-shots.test.tsx, against `moga serve --project examples/code` (a copy).
import { open, test, type App } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/layer-focus/${name}.png`;
/** A double click on the element's block on the timeline opens its tab. */
const openElement = async (app: App, scene: string, layer: string) => {
  await app.drag(`id:part-${scene}-${layer}`, { x: 0 });
  await app.drag(`id:part-${scene}-${layer}`, { x: 0 });
  await app.wait(400);
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`a code layer opens on its own preview and timeline (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.timeline.open': '*' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.clear('id:clock');
    await app.type('id:clock', '6');
    await app.submit('id:clock');
    await app.wait(1500);
    await app.screenshot(out(`before-${colorScheme}`));
    await openElement(app, 'particles', 'burst');
    // the element plays: no code, its stretch alone on the timeline, its one row
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    if (app.shows('id:doc-stage')) throw new Error('a code layer opened on its code');
    await app.waitFor('id:select-element', { timeout: 5000 });
    if (app.shows('id:part-code-knot')) throw new Error('another element is on the layer tab’s timeline');
    // a moment in the middle of its stretch
    await app.clear('id:clock');
    await app.type('id:clock', '6');
    await app.submit('id:clock');
    await app.wait(1500);
    await app.screenshot(out(`preview-${colorScheme}`));
    // a stretch of it brushed on its timeline takes a comment, as on the composition's
    await app.drag('id:part-particles-burst', { x: 160 });
    await app.wait(600);
    await app.screenshot(out(`range-${colorScheme}`));
    // the element's own tab is already it: its block offers no 打开
    if (app.shows('id:part-open-particles-burst')) throw new Error('the element’s own tab offers to open it again');
    // the header's button shows the code, and again the element
    await app.press('id:layer-source');
    await app.waitFor('id:doc-stage', { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`code-${colorScheme}`));
    // back to the element: a new stage page, which draws it alone again (it drew the whole composition, title and
    // all, when the stage was taken for the page before it)
    await app.press('id:layer-source');
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.wait(1500);
    await app.screenshot(out(`back-${colorScheme}`));
    // tabs side by side on the timeline: the composition's and the element's, each shown whole when picked again
    await app.press('id:tab-handle-composition-code');
    await app.waitFor('id:select-composition', { timeout: 10000 });
    await app.clear('id:clock');
    await app.type('id:clock', '2');
    await app.submit('id:clock');
    await app.wait(2000);
    await app.screenshot(out(`composition-${colorScheme}`));
    await app.press('id:tab-handle-doc-layer:code#particles#burst');
    await app.waitFor('id:select-element', { timeout: 10000 });
    await app.wait(1500);
    await app.screenshot(out(`again-${colorScheme}`));
  }, 120000);
