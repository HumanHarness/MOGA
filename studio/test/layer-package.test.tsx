// A local Hub with --sign-in-as and a Studio serving the layers.tsx fixture. Never publish to a live account.
import { expect, open, test } from 'nsh/test';
const server = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
for (const colorScheme of ['light', 'dark'] as const)
  test(
    'export and publish a layer · ' + colorScheme,
    async () => {
      const app = await open('./tsx-keys-entry.tsx', {
        locale: 'zh-CN',
        platform: 'macos',
        width: 1440,
        height: 960,
        network: 'live',
        colorScheme,
        storage: {
          'moga.server': server,
          'moga.ask-analytics': 'off',
          'moga.launcher': 'off',
          'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
          'moga.tabs': JSON.stringify({ width: 320 }),
          'moga.layout.v2': JSON.stringify({ layout: { t: 'stack', id: 'preview', tabs: ['preview'] }, fronts: {}, sizes: {}, homes: {}, floating: [] }),
        },
      });
      const shot = async (name: string) => {
        await app.wait(400);
        try {
          await app.screenshot('../out/studio-nsh/layer-' + name + '-' + colorScheme + '.png');
        } catch (error) {
          if (!String(error).includes('a screenshot needs a real platform')) throw error;
        }
      };
      await app.waitFor('id:rail-chat', { timeout: 60000 });
      await app.wait(1200);
      await app.keyboard.press('f6');
      await app.waitFor('id:tsx-layer-badge', { timeout: 30000 });
      await shot('tree');
      await app.rightClick('id:tsx-layer-badge');
      await shot('menu');
      expect(app.shows('id:export-layer')).toBe(true);
      await app.press('id:publish-layer');
      await app.waitUntil(() => app.shows('id:sign-in-dialog') || app.shows('id:publish-dialog'), { timeout: 12000 });
      if (app.shows('id:sign-in-dialog')) await app.press('id:sign-in-go');
      await app.waitFor('id:publish-includes', { timeout: 20000 });
      await app.type('id:publish-name', '@demo/badge-' + colorScheme);
      await shot('publish');
      if (process.env.MOGA_TEST_LAYER_PUBLISH === 'local') {
        await app.press('id:publish-go');
        await app.waitUntil(() => !app.shows('id:publish-dialog'), { timeout: 60000 });
        await shot('done');
      }
    },
    120000,
  );
