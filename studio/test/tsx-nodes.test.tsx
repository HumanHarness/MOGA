// The tab column for a composition written in TSX (features/tsx-nodes.tsx, docs/decisions/nodes.md TB7), on the web
// target: the file's phase said at all times, its layers, a layer's nodes with what each is (drawn, used), and a node's
// values by kind; a number's ◇ starts keyframes at the playhead, written to the file (writing, then saved), and the
// value then has its ◆. Pictures land in out/studio-nsh/tsx-nodes-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>`
// on its default port: nsh test --target web test/tsx-nodes.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a composition in TSX: layers, nodes and values in the tab column (${colorScheme})`, async () => {
    const app = await open('./tsx-nodes-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ width: 300 }) },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
      for (const id of ['badge', 'title', 'dots']) expect(app.shows(`id:tsx-layer-${id}`)).toBe(true);

      // a layer opens its nodes, each saying what it is; a node its values
      await app.press('id:tsx-layer-badge');
      await app.waitFor('id:tsx-node-bar');
      expect(app.accessibility('id:tsx-node-bar')?.name).toContain('已绘制');
      expect(app.accessibility('id:tsx-node-ring')?.name).toContain('被使用');
      await app.press('id:tsx-node-bar');
      await app.waitFor('id:tsx-value-bar-radius-field');
      expect(app.shows('id:tsx-value-bar-fill-color')).toBe(true);
      await app.press('id:tsx-node-donut');
      // its wire, `in`, shows the nodes it takes
      await app.waitFor('id:tsx-value-donut-in-ref');
      await app.screenshot(out(`tsx-nodes-values-${colorScheme}`));

      // ◇ starts keyframes at the playhead: written, then saved, and the value has its ◆ lit where it stands
      expect(app.accessibility('id:tsx-value-bar-radius-key')?.name).toBe('在此开始关键帧');
      await app.press('id:tsx-value-bar-radius-key');
      await app.waitFor('id:tsx-phase-ready', { timeout: 10000 });
      await app.wait(300);
      expect(app.accessibility('id:tsx-value-bar-radius-key')?.name).toBe('在此设关键帧');
      expect(app.shows('id:tsx-refused')).toBe(false);
      await app.screenshot(out(`tsx-nodes-keyed-${colorScheme}`));
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1000);
    }
  });
