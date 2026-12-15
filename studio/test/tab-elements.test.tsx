// The tab column's third part, on the web target: the composition in front's own elements (not those inside a nested
// one), each with its kind's icon and colour. Resting on one outlines it on the preview; a press picks it as a click on
// the preview does, a nested composition too; its open button (or a double click) opens it in a tab (switched to when
// it is already open, added when not).
// Folded, only the heading shows. Pictures land in out/studio-nsh/tab-elements-*.png.
// Against a running `moga serve` on its default port: nsh test --target web test/tab-elements.test.tsx
import { expect, open, test } from 'nsh/test';

import { openWords } from './words';
const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
type App = Awaited<ReturnType<typeof open>>;
const tabCount = (app: App) =>
  ['composition-list-demo', 'composition-teaser-slash', 'doc-layer:list-demo##demo-inner'].filter((id) => app.shows(`id:tab-${id}`)).length;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the element list (${colorScheme})`, async () => {
    const app = await open('./elements-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ width: 240 }) },
    });
    await app.waitFor('id:stage-ready', { timeout: 60000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    // the project is shared with the other tests: the demo composition goes again whatever happens
    try {
      await app.waitFor('id:tab-composition-list-demo', { timeout: 15000 });
      await app.waitFor('id:element-row-demo-card', { timeout: 10000 });
      await app.waitFor('id:stage-ready', { timeout: 60000 });
      await app.clear('id:clock');
      await app.type('id:clock', '0.6');
      await app.submit('id:clock');
      await app.wait(500);

      // the composition's own elements, in document order; nothing from inside a nested one
      const ids = ['demo-title', 'demo-card', 'demo-shot', 'demo-inner'];
      for (const id of ids) expect(app.shows(`id:element-row-${id}`)).toBe(true);
      expect(app.shows('id:element-row-demo-inner-card')).toBe(false);
      const ys = ids.map((id) => app.layout(`id:element-row-${id}`)!.y);
      expect([...ys].sort((a, b) => a - b)).toEqual(ys);
      expect(app.layout('id:element-list')!.y).toBeGreaterThan(app.layout('id:tab-strip')!.y);

      // resting on one outlines it on the preview
      await app.hover('id:element-row-demo-card');
      await app.waitFor('id:hovered-box', { timeout: 3000 });
      await app.screenshot(out(`tab-elements-hover-${colorScheme}`));

      // a press picks it, as a click on the preview does: the selection toolbar comes up
      await app.press('id:element-row-demo-card');
      await openWords(app, 3000);
      await app.waitFor('id:selection-toolbar', { timeout: 3000 });
      await app.wait(500);
      await app.screenshot(out(`tab-elements-picked-${colorScheme}`));
      // Seeking a sibling keeps the picked row and its disclosure, even on a composition that can open.
      await app.press('id:element-adjust-demo-card');
      await app.waitFor('id:element-values-demo-card', { timeout: 3000 });
      await app.press('id:element-seek-start-demo-card');
      await app.waitUntil(() => app.value('id:clock') === '0:00.27', { timeout: 3000 });
      await app.press('id:element-seek-start-demo-shot');
      await app.waitUntil(() => app.value('id:clock') === '0:00.50', { timeout: 3000 });
      expect(app.accessibility('id:element-row-demo-card')?.selected).toBe(true);
      expect(app.shows('id:element-values-demo-card')).toBe(true);
      expect(app.shows('id:tab-composition-teaser-slash')).toBe(false);
      await app.press('id:element-seek-start-demo-inner');
      await app.waitUntil(() => app.value('id:clock') === '0:01.00', { timeout: 3000 });
      await app.press('id:element-adjust-demo-card');
      await app.keyboard.press('escape');
      await app.wait(300);

      // a press on a nested composition picks it, as on any element: no tab opens
      await app.press('id:element-row-demo-shot');
      await openWords(app, 3000);
      await app.waitFor('id:selection-toolbar', { timeout: 3000 });
      expect(app.shows('id:tab-composition-teaser-slash')).toBe(false);
      await app.keyboard.press('escape');
      await app.wait(300);
      // its open button, not open yet: added to the tabs and in front
      await app.press('id:element-open-demo-shot');
      await app.waitFor('id:tab-composition-teaser-slash', { timeout: 5000 });
      await app.wait(500);
      expect(app.shows('id:element-row-demo-card')).toBe(false);
      const n = tabCount(app);
      // already open: switched to, not added again
      await app.press('id:tab-handle-composition-list-demo');
      await app.waitFor('id:element-row-demo-shot', { timeout: 5000 });
      await app.press('id:element-open-demo-shot');
      await app.wait(800);
      expect(tabCount(app)).toBe(n);
      expect(app.shows('id:element-row-demo-card')).toBe(false);

      // an inline nested composition: a press picks it, a double click opens it in a tab of its own, once
      await app.press('id:tab-handle-composition-list-demo');
      await app.waitFor('id:element-row-demo-inner', { timeout: 5000 });
      await app.press('id:element-row-demo-inner');
      await openWords(app, 3000);
      await app.waitFor('id:selection-toolbar', { timeout: 3000 });
      expect(app.shows('id:tab-doc-layer:list-demo##demo-inner')).toBe(false);
      await app.press('id:element-adjust-demo-inner');
      await app.waitFor('id:param-row-anchorX', { timeout: 5000 });
      const transforms = ['anchorX', 'anchorY', 'x', 'y', 'scale', 'rotate', 'opacity'];
      const transformRows = () => transforms.map((name) => app.layout(`id:param-row-${name}`)!.y);
      expect(transformRows()).toEqual([...transformRows()].sort((a, b) => a - b));
      expect(Number(app.accessibility('id:param-anchorX-field')?.value)).toBe(960);
      expect(Number(app.accessibility('id:param-anchorY-field')?.value)).toBe(540);
      expect(app.shows('id:element-row-demo-inner-card')).toBe(false);
      await app.press('id:param-key-toggle-anchorX');
      await app.press('id:param-stops-toggle-anchorX');
      await app.waitFor('id:param-stops-anchorX', { timeout: 5000 });
      await app.waitUntil(() => !app.shows('id:param-row-y'), { timeout: 5000 });
      await app.press('id:element-values-toggle-demo-inner');
      await app.waitFor('id:param-row-opacity', { timeout: 5000 });
      expect(transformRows()).toEqual([...transformRows()].sort((a, b) => a - b));
      await app.press('id:element-adjust-demo-inner');

      // A text element with intrinsic height keeps its automatic centre until a pixel position is entered.
      await app.press('id:element-adjust-demo-caption');
      await app.waitFor('id:param-anchorY-auto', { timeout: 5000 });
      await app.type('id:param-anchorY-auto', '17');
      await app.submit('id:param-anchorY-auto');
      await app.waitFor('id:param-anchorY-field', { timeout: 5000 });
      expect(Number(app.accessibility('id:param-anchorY-field')?.value)).toBe(17);
      await app.press('id:param-key-toggle-anchorY');
      await app.press('id:param-stops-toggle-anchorY');
      await app.waitFor('id:param-stops-anchorY', { timeout: 5000 });
      await app.press('id:element-adjust-demo-caption');
      await app.keyboard.press('escape');
      await app.wait(600);
      await app.press('id:element-row-demo-inner');
      await app.press('id:element-row-demo-inner');
      await app.waitFor('id:tab-doc-layer:list-demo##demo-inner', { timeout: 5000 });
      await app.waitFor('id:element-row-demo-inner-card', { timeout: 5000 });
      expect(app.shows('id:element-row-demo-title')).toBe(false);
      await app.press('id:element-row-demo-inner-card');
      await app.press('id:element-adjust-demo-inner-card');
      await app.waitFor('id:element-values-demo-inner-card', { timeout: 5000 });
      // The parent starts at 1 s. These values use the parent's clock.
      const seconds = (field: string) => Number(app.accessibility(`id:timing-${field}`)?.value);
      expect(seconds('start')).toBe(0);
      expect(seconds('end')).toBe(2);
      expect(app.shows('id:timing-duration')).toBe(true);
      await app.press('id:timing-end');
      await app.clear('id:timing-end-input');
      await app.type('id:timing-end-input', '1.5');
      await app.submit('id:timing-end-input');
      await app.waitUntil(() => seconds('end') === 1.5, { timeout: 5000 });
      expect(seconds('start')).toBe(0);

      await app.press('id:timing-position');
      await app.clear('id:timing-position-input');
      await app.type('id:timing-position-input', '0.5');
      await app.submit('id:timing-position-input');
      await app.waitUntil(() => seconds('start') === 0.5 && seconds('end') === 2, { timeout: 5000 });
      await app.press('id:element-seek-start-demo-inner-card');
      await app.waitUntil(() => app.value('id:clock') === '0:01.50', { timeout: 3000 });
      expect(app.shows('id:element-values-demo-inner-card')).toBe(true);

      await app.press('id:tab-handle-composition-list-demo');
      await app.waitFor('id:element-row-demo-inner', { timeout: 5000 });
      await app.press('id:element-open-demo-inner');
      await app.wait(800);
      expect(tabCount(app)).toBe(3);

      // folded: only the heading
      await app.press('id:tab-handle-composition-list-demo');
      await app.waitFor('id:element-list-toggle', { timeout: 5000 });
      await app.press('id:element-list-toggle');
      await app.wait(300);
      expect(app.shows('id:element-rows')).toBe(false);
      await app.press('id:element-list-toggle');
      await app.waitFor('id:element-rows', { timeout: 3000 });
    } finally {
      // the other tests open the project's first composition
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 120000);
