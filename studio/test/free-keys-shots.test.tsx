// With nothing that can answer, the setup card's first step offers the services with a free model as chips (GLM first in
// Chinese, Gemini, OpenRouter): one press picks the service and its free model and says in one line what limits it.
// Run against a `moga serve` that has no agent ready (no keys, no `claude` or `codex` on its PATH).
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the setup card offers free models (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off' },
    });
    await app.waitFor('id:chat-setup', { timeout: 20000 });
    await app.waitFor('id:chat-setup-free', { timeout: 10000 });
    await app.wait(300);
    await app.screenshot(out(`free-setup-${colorScheme}`));
    await app.press('id:chat-setup-free-zhipu');
    await app.wait(300);
    expect(app.texts().some((t) => t.startsWith('glm-4.7-flash'))).toBe(true);
    expect(app.shows('id:chat-setup-free-note')).toBe(true);
    // the model's mark follows it: GLM's, not the DeepSeek the card started on
    expect(app.shows('id:brand-glm')).toBe(true);
    await app.screenshot(out(`free-setup-zhipu-${colorScheme}`));
    // a pasted key shows only its first and last four characters; pressing it shows it whole to fix
    await app.paste('id:chat-setup-key', { text: 'a1b2c3d4e5f6.Zz9Yy8Xx7Ww6Vv5' });
    await app.waitFor('id:chat-setup-key-hidden', { timeout: 3000 });
    expect(app.texts()).toContain('a1b2••••••6Vv5');
    await app.screenshot(out(`free-setup-key-hidden-${colorScheme}`));
    await app.press('id:chat-setup-key-hidden');
    await app.waitFor('id:chat-setup-key', { timeout: 3000 });
    await app.press('id:chat-setup-free-gemini');
    await app.wait(300);
    expect(app.texts().some((t) => t.startsWith('gemini-3.8-flash'))).toBe(true);
    await app.screenshot(out(`free-setup-gemini-${colorScheme}`));
  }, 60000);
