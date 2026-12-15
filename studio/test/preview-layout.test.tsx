// Isolated moga serve with engine/fixture/source/layers.tsx under compositions/.
import { expect, open, test } from 'nsh/test';

// Use --target macos to capture the same states for review.

const server = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
for (const colorScheme of ['light', 'dark'] as const)
  test(
    'preview property placement · ' + colorScheme,
    async () => {
      const stack = (id: string) => ({ t: 'stack', id, tabs: [id] });
      const app = await open('./tsx-nodes-entry.tsx', {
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
      const position = async (place: string) => {
        await app.press('id:preview-properties-position');
        await app.waitFor('id:position-' + place);
        await app.press('id:position-' + place);
        await app.wait(350);
      };
      await app.waitFor('id:rail-chat', { timeout: 60000 });
      await app.keyboard.press('f6');
      await app.waitFor('id:tsx-layer-badge', { timeout: 30000 });
      try {
        await app.waitFor('id:tsx-props');
        await app.press('id:tsx-layer-badge');
        await app.waitFor('id:tsx-node-bar');
        await app.press('id:tsx-node-bar');
        await app.waitFor('id:tsx-values-bar');
        await shot('a');
        expect(app.shows('id:tsx-layer-badge-properties')).toBe(false);
        await app.keyboard.press('f1');
        await app.waitUntil(() => !app.shows('id:tsx-props'));
        expect(app.shows('id:tsx-values-bar')).toBe(false);
        await app.press('id:preview-properties');
        await app.waitFor('id:tsx-node-bar-properties');
        await app.press('id:tsx-node-bar-properties');
        await app.waitFor('id:tsx-values-bar');
        await app.press('id:tsx-layer-badge-properties');
        await app.waitFor('id:tsx-properties-badge');
        expect(app.shows('id:tsx-values-bar')).toBe(true);
        await shot('b');
        await app.press('id:tsx-layer-badge-tree');
        await app.waitUntil(() => !app.shows('id:tsx-node-bar'));
        expect(app.shows('id:tsx-properties-badge')).toBe(true);
        await app.press('id:tsx-layer-badge-tree');
        await app.waitFor('id:tsx-values-bar');
        await app.press('id:tsx-node-bar');
        const time = app.value('id:clock');
        await position('bottom');
        await app.waitFor('id:preview-bottom');
        await app.waitFor('id:tsx-values-bar');
        expect(app.shows('id:tsx-properties-badge')).toBe(false);
        expect(app.value('id:clock')).toBe(time);
        await app.drag('id:tab-column-below', { x: 0, y: 0 });
        await shot('c');
        {
          const height = (id: string) => app.layout('id:' + id)!.height;
          const bottom = height('preview-bottom'),
            tabs = height('tab-column-tabs');
          const divider = 'label:调整属性高度 · 双击复位 >> nth=';
          await app.drag(divider + '1', { x: 0, y: -36 });
          await app.wait(350);
          expect(height('preview-bottom') > bottom + 10).toBe(true);
          expect(Math.abs(height('tab-column-tabs') - tabs) < 2).toBe(true);
          const resized = height('preview-bottom');
          await app.drag(divider + '0', { x: 0, y: -25 });
          await app.wait(350);
          expect(height('tab-column-tabs') < tabs - 10).toBe(true);
          expect(Math.abs(height('preview-bottom') - resized) < 2).toBe(true);
          expect(height('tab-strip') >= 30).toBe(true);
          await shot('resized');
          // A divider receives pointer down/up through drag, like tab-column.test.tsx.
          for (const index of [0, 1]) {
            await app.drag(divider + index, { x: 0, y: 0 });
            await app.drag(divider + index, { x: 0, y: 0 });
            await app.wait(350);
          }
          expect(Math.abs(height('tab-column-tabs') - tabs) < 2).toBe(true);
          expect(Math.abs(height('preview-bottom') - bottom) < 2).toBe(true);
        }
        await app.press('id:preview-properties');
        await app.waitUntil(() => !app.shows('id:preview-bottom'));
        await app.press('id:preview-properties');
        await app.waitFor('id:preview-bottom');
        await position('inline');
        await app.waitFor('id:tsx-properties-badge');
        await app.waitFor('id:tsx-values-bar');
        await app.press('id:rail-properties');
        await app.waitFor('id:tsx-props');
        expect(app.shows('id:tsx-layer-badge-properties')).toBe(true);
        await shot('both');
      } catch (error) {
        await shot('failure');
        throw error;
      }
    },
    240000,
  );
