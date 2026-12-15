// Isolated moga serve with engine/fixture/source/layers.tsx under compositions/.
import { expect, open, test } from 'nsh/test';

// Use --target macos to capture the same states for review.

const server = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
for (const colorScheme of ['light', 'dark'] as const)
  test(
    'inline property focus · ' + colorScheme,
    async () => {
      const stack = (id: string) => ({ t: 'stack', id, tabs: [id] });
      const app = await open('./tsx-keys-entry.tsx', {
        locale: 'zh-CN',
        platform: 'macos',
        width: 1600,
        height: 1060,
        network: 'live',
        colorScheme,
        storage: {
          'moga.server': server,
          'moga.ask-analytics': 'off',
          'moga.launcher': 'off',
          'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
          'moga.tabs': JSON.stringify({ width: 320 }),
          'moga.layout.v2': JSON.stringify({
            layout: { t: 'split', id: 'root', axis: 'row', kids: [stack('preview'), stack('properties')] },
            fronts: {},
            sizes: { root: [1220, 380] },
            homes: {},
            floating: [],
          }),
        },
      });
      const shot = async (name: string) => {
        if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
        await app.wait(300);
        try {
          await app.screenshot('../out/studio-nsh/layout-' + name + '-' + colorScheme + '.png');
        } catch (error) {
          if (!String(error).includes('a screenshot needs a real platform')) throw error;
        }
      };
      await app.waitFor('id:rail-chat', { timeout: 60000 });
      await app.keyboard.press('f6');
      await app.waitFor('id:tsx-layer-badge', { timeout: 30000 });
      try {
        expect(app.shows('id:panel-properties')).toBe(false);
        expect(app.shows('id:preview-properties')).toBe(false);
        const top = () => app.layout('id:tab-column-tabs')!.height;
        await app.wait(350);
        const initial = top();
        await app.drag('label:调整标签和下方列表的高度', { x: 0, y: 48 });
        await app.wait(350);
        expect(top() > initial + 15).toBe(true);
        await app.drag('label:调整标签和下方列表的高度', { x: 0, y: -48 });
        await app.wait(350);
        await app.press('id:tsx-layer-badge');
        await app.waitFor('id:tsx-node-bar');
        await app.press('id:tsx-node-bar');
        await app.waitFor('id:tsx-value-bar-radius-field');
        expect(app.shows('id:tsx-value-bar-fill-key')).toBe(false);
        expect(app.layout('id:tsx-value-bar-radius-key')!.x > app.layout('id:tsx-value-bar-radius-field')!.x).toBe(true);
        await app.press('id:tsx-layer-badge-properties');
        await app.waitFor('id:tsx-value-badge-scale-key');
        expect(app.shows('id:tsx-value-badge-rotate-key')).toBe(false);
        await shot('tree');
        // Expanded properties move the following sibling down without shifting the icon or key columns.
        const box = (id: string) => app.layout('id:tsx-' + id)!;
        expect(box('node-bar').x).toBe(box('layer-badge').x);
        expect(box('value-bar-radius-focus').x > box('node-bar').x).toBe(true);
        expect(box('value-bar-radius-key').x).toBe(box('value-badge-scale-key').x);
        expect(box('node-spark').y >= box('value-bar-w').y + box('value-bar-w').height).toBe(true);
        await app.press('id:tsx-layer-badge-properties');
        await app.press('id:tsx-value-bar-radius-focus');
        await app.waitFor('id:playbar-property');
        await shot('inline');
        await app.press('id:playbar-toggle-key');
        await app.waitFor('id:key-chip-badge/bar/radius', { timeout: 15000 });
        await app.waitFor('id:tsx-layer-badge-keys');
        await app.press('id:tsx-layer-badge-keys');
        await app.waitFor('id:tsx-value-bar-radius-key');
        await app.waitUntil(() => !app.shows('id:tsx-value-bar-h'));
        expect(app.shows('id:tsx-node-ring')).toBe(false);
        await shot('only');
        await app.press('id:tsx-layer-badge-keys');
        await app.waitFor('id:tsx-value-bar-h');
        await app.press('id:tsx-value-bar-radius-key');
        await app.waitUntil(() => !app.shows('id:key-chip-badge/bar/radius'), { timeout: 15000 });
        await app.waitFor('id:playbar-toggle-key');
        await app.press('id:playbar-undo');
        await app.waitFor('id:key-chip-badge/bar/radius', { timeout: 15000 });
        await app.press('id:playbar-redo');
        await app.waitUntil(() => !app.shows('id:key-chip-badge/bar/radius'), { timeout: 15000 });
        await app.keyboard.press('f8');
        await app.waitFor('id:key-chip-badge/bar/radius', { timeout: 15000 });
        await app.press('id:key-chip-all');
        expect(app.shows('id:playbar-property')).toBe(false);
        await app.press('id:tsx-layer-badge-tree');
        await app.waitUntil(() => !app.shows('id:tsx-node-bar'));
        await app.press('id:key-chip-badge/bar/radius');
        await app.waitFor('id:tsx-values-bar');
        await app.waitFor('id:playbar-key-18');
        await app.drag('id:playbar-key-18', { x: 0, y: 0 });
        await app.waitFor('id:playbar-key-18-focus');
        await app.press('id:tsx-value-bar-radius-field');
        await app.waitFor('id:tsx-value-bar-radius-field-input');
        await app.clear('id:tsx-value-bar-radius-field-input');
        await app.type('id:tsx-value-bar-radius-field-input', '72');
        await app.submit('id:tsx-value-bar-radius-field-input');
        await app.waitUntil(() => app.accessibility('id:playbar-property')?.value === '72', { timeout: 10000 });
        expect(app.shows('text:badge/bar/radius   72')).toBe(false);
        await shot('linked');
        await app.press('id:tsx-node-bar-keys');
        await app.waitUntil(() => !app.shows('id:tsx-value-bar-h'));
        await shot('node');
        await app.press('id:close-tsx-compositions/layers.tsx');
        await app.waitUntil(() => !app.shows('id:tsx-layer-badge'));
        await app.keyboard.press('f6');
        await app.waitFor('id:key-chip-badge/bar/radius', { timeout: 20000 });
        await app.waitFor('id:playbar-key-18');
        await app.drag('id:playbar-key-18', { x: 0, y: 0 });
        await app.waitFor('id:playbar-key-18-focus');
        await app.waitUntil(() => app.accessibility('id:playbar-property')?.value === '72');
        await shot('reopen');
      } catch (error) {
        await shot('failure');
        throw error;
      } finally {
        await app.keyboard.press('f7');
        await app.wait(1000);
      }
    },
    240000,
  );
