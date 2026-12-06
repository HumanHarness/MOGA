// Pictures of the model picker, for a PR's Before and After: Settings' model service and the composer's model button,
// open, in light and dark. nsh test --target web test/picker-shots.test.tsx, against a seeded demo (node
// scripts/studio-seed.ts) served on 8790 whose MOGA home has OpenCode Go set up with a key.
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
/** Set to 'before' on main for the PR's Before pictures. */
const tag: string = 'after';
const out = (name: string) => `../out/picker-shots/${tag}-${name}.png`;
const storage = (extra: Record<string, string> = {}) => ({
  'moga.ask-analytics': 'off',
  'moga.settings': ZH,
  'moga.launcher': 'off',
  ...extra,
});

for (const colorScheme of ['light', 'dark'] as const)
  test(`the model picker (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1280,
      height: 820,
      colorScheme,
      network: 'live',
      storage: storage(
        tag === 'after'
          ? {
              'moga.model-favorites': JSON.stringify(['opencode-go/deepseek-v4.1-flash', 'opencode-go/kimi-k3']),
            }
          : {},
      ),
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-agent');
    await app.waitFor('id:settings-provider');
    await app.press('id:settings-provider');
    await app.waitFor('id:settings-families');
    await app.waitUntil(() => app.texts().some((t) => /OpenCode Go 的 \d+ 个模型/.test(t)), { timeout: 15000 });
    await app.wait(400);
    await app.screenshot(out(`settings-${colorScheme}`));
    if (app.shows('id:settings-family-all')) {
      await app.press('id:settings-family-all');
      await app.wait(300);
      await app.screenshot(out(`settings-all-${colorScheme}`));
    }
    await app.keyboard.press('escape');
    await app.wait(200);
    await app.press('id:rail-settings');
    if (!app.shows('id:engine-pick')) await app.press('id:rail-chat');
    await app.waitFor('id:engine-pick');
    await app.press('id:engine-pick');
    await app.waitFor('id:engine-pick-families', { timeout: 40000 });
    await app.wait(1500);
    await app.screenshot(out(`composer-${colorScheme}`));
    if (app.shows('id:engine-pick-family-all')) {
      await app.press('id:engine-pick-family-all');
      await app.wait(300);
      await app.screenshot(out(`composer-all-${colorScheme}`));
      // a model's star shows on the row under the pointer or the keys; pressing it keeps the model
      if (app.shows('id:engine-pick-star-opencode-go/glm-5.3')) {
        await app.press('id:engine-pick-star-opencode-go/glm-5.3');
        await app.wait(300);
        await app.press('id:engine-pick-family-favorites');
        await app.wait(300);
        await app.screenshot(out(`composer-starred-${colorScheme}`));
      }
      await app.type('text:搜索模型或服务', 'kimi');
      await app.wait(400);
      await app.screenshot(out(`composer-typed-${colorScheme}`));
    }
  }, 90000);
