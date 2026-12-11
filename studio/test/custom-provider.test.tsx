// A custom OpenAI-compatible service that lists no models (its /models answers 404, as some keys of Huawei's ModelArts
// MaaS do): the composer's setup asks for the model ID in a field of its own, says a model is still needed (not a key)
// when none is given, and connects with the ID typed. The IDs typed are kept: Settings › 模型服务 lists them to switch
// between or remove, and the composer's model menu lists them. Run against a `moga serve` with no agent ready and an
// OpenAI-compatible server on http://127.0.0.1:8791/openai/v1 whose /models is 404 (remove $MOGA_HOME/providers.json
// before each run).
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;
const URL = 'http://127.0.0.1:8791/openai/v1';

for (const colorScheme of ['light', 'dark'] as const)
  test(`a custom service with no model list takes model IDs typed, keeps them, and switches between them (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off' },
    });
    await app.waitFor('id:chat-setup', { timeout: 20000 });
    await app.press('id:chat-setup-more');
    await app.waitFor('id:chat-setup-service-families', { timeout: 3000 });
    await app.press('id:chat-setup-service-family-other');
    await app.wait(200);
    await app.press('text:自定义（OpenAI 兼容）');
    await app.wait(300);
    // step 3 is the model ID to type: there is no list to pick from
    expect(app.shows('id:chat-setup-model-id')).toBe(true);
    expect(app.shows('id:chat-setup-provider')).toBe(false);
    await app.type('id:chat-setup-url', URL);
    await app.type('id:chat-setup-key', 'sk-custom-0123456789abcdef');
    await app.wait(800);
    await app.screenshot(out(`custom-provider-field-${colorScheme}`));
    // connected with no model ID: a model is what is missing, not the key
    await app.press('id:chat-setup-connect');
    await app.waitFor('id:chat-setup-status', { timeout: 10000 });
    expect(app.texts().some((t) => t.startsWith('还差一个模型'))).toBe(true);
    expect(app.texts().includes('还差一个 key')).toBe(false);
    await app.screenshot(out(`custom-provider-need-model-${colorScheme}`));
    await app.type('id:chat-setup-model-id', 'deepseek-v4.1');
    await app.press('id:chat-setup-connect');
    for (let i = 0; i < 50 && app.shows('id:chat-setup'); i++) await app.wait(200);
    expect(app.shows('id:chat-setup')).toBe(false);
    // Settings › 模型服务: another ID typed is kept beside the first, the one in use filled
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-nav-agent', { timeout: 5000 });
    await app.press('id:settings-nav-agent');
    await app.waitFor('id:settings-model-id', { timeout: 5000 });
    await app.type('id:settings-model-id', 'glm-5');
    await app.press('id:settings-key-save');
    await app.waitFor('id:settings-added-glm-5', { timeout: 10000 });
    expect(app.shows('id:settings-added-deepseek-v4.1')).toBe(true);
    await app.screenshot(out(`custom-provider-settings-${colorScheme}`));
    // the composer's model menu lists both to switch between
    await app.keyboard.press('Escape');
    await app.wait(300);
    await app.press('id:engine-pick');
    await app.wait(500);
    expect(app.texts().some((t) => t.includes('glm-5'))).toBe(true);
    expect(app.texts().some((t) => t.includes('v4.1'))).toBe(true);
    await app.screenshot(out(`custom-provider-menu-${colorScheme}`));
  }, 90000);
