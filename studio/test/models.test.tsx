// A model service's whole list in Settings, picked by typing and the keys; and the composer's model and approval
// buttons, which say a model's short name and fold to their marks when the chat panel is narrow.
// nsh test --target web test/models.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts) whose MOGA home
// has OpenRouter set up (its catalogue answers without a key).
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`a service's whole model list, by typing and the keys (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-agent');
    await app.waitFor('id:settings-model');
    // the service's own list, all of it, read as soon as the page opens
    await app.waitUntil(() => app.texts().some((t) => /OpenRouter 的 \d{3,} 个模型/.test(t)), { timeout: 15000 });
    await app.press('id:settings-model-input');
    await app.wait(300);
    await app.screenshot(out(`models-open-${colorScheme}`));
    // typing narrows it; the arrows move the highlight and Return takes it
    await app.type('id:settings-model-input', 'deepseek');
    await app.wait(500);
    await app.screenshot(out(`models-typed-${colorScheme}`));
    expect(app.texts().some((t) => t.startsWith('openai/'))).toBe(false);
    await app.keyboard.press('down');
    await app.keyboard.press('down');
    await app.wait(200);
    await app.screenshot(out(`models-keys-${colorScheme}`));
    await app.keyboard.press('enter');
    await app.wait(300);
    expect(app.shows('label:DeepSeek')).toBe(true);
    await app.screenshot(out(`models-picked-${colorScheme}`));
  }, 60000);

for (const colorScheme of ['light', 'dark'] as const)
  test(`the composer's model and approval buttons fold to marks when narrow (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    if (!app.shows('id:engine-pick')) await app.press('id:rail-chat');
    await app.waitFor('id:engine-pick');
    await app.wait(500);
    await app.screenshot(out(`composer-wide-${colorScheme}`));
    // the chat panel gets narrower with the window: the approval choice folds first, then the model
    for (const width of [1100, 900, 760]) {
      await app.setViewport(width, 900);
      await app.wait(500);
      await app.screenshot(out(`composer-${width}-${colorScheme}`));
    }
  }, 60000);
