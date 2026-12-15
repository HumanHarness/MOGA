// The tab column for a composition written in TSX (features/tsx-nodes.tsx, docs/decisions/nodes.md TB7), on the web
// target: select a layer, open a node by name, start keyframes and check that the
// value then has its ◆. Pictures land in out/studio-nsh/tsx-nodes-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>`
// on its default port: nsh test --target web test/tsx-nodes.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const [colorScheme, width] of [
  ['light', 300],
  ['dark', 300],
  ['light', 232],
] as const)
  test(`a composition in TSX: layers, nodes and values in the tab column (${colorScheme}, ${width})`, async () => {
    const app = await open('./tsx-nodes-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ width }) },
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
      expect(app.accessibility('id:tsx-node-bar')?.name).toBe('bar');
      const nodeId = 'id:tsx-node-ring';
      expect(app.accessibility(nodeId)?.name).toBe(nodeId.split('-').at(-1));
      await app.press('id:tsx-node-bar');
      await app.waitFor('id:tsx-value-bar-radius-field');
      expect(app.shows('id:tsx-value-bar-fill-color')).toBe(true);
      if (width === 232) {
        await app.wait(300);
        const label = app.layout('id:tsx-value-bar-radius-focus')!;
        const field = app.layout('id:tsx-value-bar-radius-field')!;
        const key = app.layout('id:tsx-value-bar-radius-key')!;
        expect(label.y + label.height <= field.y).toBe(true);
        expect(field.x + field.width <= key.x).toBe(true);
        await app.screenshot(out('tsx-nodes-narrow-' + colorScheme));
        return;
      }
      await app.press('id:tsx-node-donut');
      // its wire, `in`, shows the nodes it takes
      await app.waitFor('id:tsx-value-donut-in-ref');
      await app.screenshot(out(`tsx-nodes-values-${colorScheme}`));

      // ◇ starts keyframes at the playhead: written, then saved, and the value has its ◆ lit where it stands
      expect(app.accessibility('id:tsx-value-bar-radius-key')?.name).toBe('在这里加关键帧');
      await app.press('id:tsx-value-bar-radius-key');
      await app.waitFor('id:tsx-phase-ready', { timeout: 10000 });
      await app.wait(300);
      expect(app.accessibility('id:tsx-value-bar-radius-key')?.name).toBe('删掉这个关键帧');
      expect(app.shows('id:tsx-refused')).toBe(false);
      await app.screenshot(out(`tsx-nodes-keyed-${colorScheme}`));
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1000);
    }
  });

for (const colorScheme of ['light', 'dark'] as const)
  test(
    'layer hover ' + colorScheme,
    async () => {
      const app = await open('./tsx-nodes-entry.tsx', {
        locale: 'zh-CN',
        width: 1380,
        height: 928,
        colorScheme,
        network: 'live',
        storage: {
          'moga.server': SERVER,
          'moga.ask-analytics': 'off',
          'moga.settings': ZH,
          'moga.launcher': 'off',
          'moga.tabs': JSON.stringify({ width: 358 }),
        },
      });
      await app.waitFor('id:rail-chat', { timeout: 30000 });
      await app.keyboard.press('f6');
      await app.waitFor('id:tsx-layer-title', { timeout: 20000 });
      if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
      await app.press('id:tsx-layer-title-properties');
      await app.waitFor('id:tsx-value-title-opacity-key');
      for (const name of ['opacity', 'rotate', 'scale']) {
        expect(app.shows('id:tsx-value-title-' + name + '-slider')).toBe(true);
        expect(app.shows('id:tsx-value-title-' + name + '-field')).toBe(true);
      }
      const shot = async (name: string) => {
        await app.wait(460);
        await app.screenshot(out('adapt-after-' + name + '-' + colorScheme));
      };
      await app.hover('id:tsx-value-title-x-focus');
      await shot('hover');
      await app.press('id:tsx-value-title-x-focus');
      await app.waitFor('id:playbar-property');
      await app.hover('id:tsx-layer-title');
      await shot('select');
      await app.hover('id:tsx-value-title-x-focus');
      await shot('selected-hover');
      expect(app.shows('id:param-stops-title/opacity')).toBe(false);
      await app.press('id:param-stops-toggle-title/opacity');
      await app.waitFor('id:param-stop-title/opacity-24');
      await shot('expanded');
      await app.press('id:param-stop-title/opacity-24');
      await app.waitUntil(() => app.value('id:clock') === '0:00.80');
      expect(app.shows('id:param-ease-title/opacity-24')).toBe(false);
      const first = app.layout('id:param-stop-title/opacity-0')!;
      const last = app.layout('id:param-stop-title/opacity-24')!;
      expect(first.x).toBe(last.x);
      expect(first.y + first.height <= last.y).toBe(true);
      expect(app.layout('id:param-stops-title/opacity')!.height).toBe(2 * first.height);
      await shot('seek');
      await app.press('id:param-stops-toggle-title/opacity');
      await app.waitUntil(() => !app.shows('id:param-stops-title/opacity'));
    },
    90000,
  );
