// A custom service whose model list sits beside its chat path (as ModelArts MaaS's: chat at …/openai/v1, list at
// /v1/models): once its key is in, step 3 is the list read from it, not a field to type in, and a model not opened
// for the key is left out. Run against a `moga serve` with no agent ready and a server on http://127.0.0.1:8792 that
// answers /v1/models (remove $MOGA_HOME/providers.json before each run).
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a custom service's list beside its chat path is read, and step 3 picks from it (${colorScheme})`, async () => {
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
    await app.type('id:chat-setup-url', 'http://127.0.0.1:8792/openai/v1');
    await app.type('id:chat-setup-key', 'sk-maas-0123456789abcdef');
    for (let i = 0; i < 30 && !app.shows('id:chat-setup-provider'); i++) await app.wait(200);
    expect(app.shows('id:chat-setup-provider')).toBe(true);
    await app.press('id:chat-setup-provider');
    await app.waitFor('id:chat-setup-families', { timeout: 3000 });
    expect(app.texts().some((t) => t.includes('glm-5.3'))).toBe(false);
    await app.screenshot(out(`custom-provider-list-${colorScheme}`));
  }, 60000);
