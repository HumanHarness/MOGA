// A custom OpenAI-compatible service that lists no models (its /models answers 404, as some keys of Huawei's ModelArts
// MaaS do): after 接上 the composer's setup says a model is still needed, not a key (it once said 还差一个 key with the
// key kept), takes a model id typed into step 3's picker, and connects. Run against a `moga serve` with no agent ready
// and an OpenAI-compatible server on http://127.0.0.1:8791/openai/v1 whose /models is 404.
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;
const URL = 'http://127.0.0.1:8791/openai/v1';

for (const colorScheme of ['light', 'dark'] as const)
  test(`a custom service with no model list needs a model, and takes one typed (${colorScheme})`, async () => {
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
    await app.type('id:chat-setup-url', URL);
    await app.type('id:chat-setup-key', 'sk-custom-0123456789abcdef');
    await app.wait(800);
    await app.press('id:chat-setup-connect');
    await app.waitFor('id:chat-setup-status', { timeout: 10000 });
    const said = app.texts().join('\n');
    expect(said.includes('还差一个模型')).toBe(true);
    expect(said.includes('还差一个 key')).toBe(false);
    await app.screenshot(out(`custom-provider-need-model-${colorScheme}`));
    // step 3: the service lists nothing, so the id typed is offered as it is
    await app.press('id:chat-setup-provider');
    await app.waitFor('id:chat-setup-families', { timeout: 3000 });
    await app.type('label:搜索模型或服务', 'deepseek-v4.1');
    await app.wait(300);
    await app.screenshot(out(`custom-provider-typed-${colorScheme}`));
    await app.keyboard.press('Enter');
    await app.wait(300);
    expect(app.texts().some((t) => t === 'deepseek-v4.1')).toBe(true);
    await app.press('id:chat-setup-connect');
    // connected: the setup card goes
    for (let i = 0; i < 50 && app.shows('id:chat-setup'); i++) await app.wait(200);
    expect(app.shows('id:chat-setup')).toBe(false);
    await app.screenshot(out(`custom-provider-connected-${colorScheme}`));
  }, 60000);
