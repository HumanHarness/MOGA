// With nothing that can answer (no model service key, no Claude Code or Codex login), the composer asks for a model
// service and its key right where the message is typed, and goes back to an ordinary composer once one is connected.
// Run against a `moga serve` that has no agent ready (no OPENCODE_GO_API_KEY, no `claude` or `codex` on its PATH).
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const lang of ['zh-CN', 'en'] as const)
  for (const colorScheme of ['light', 'dark'] as const)
    test(`the composer sets up a model service (${lang}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: lang,
        width: 1440,
        height: 900,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: lang }), 'moga.launcher': 'off' },
      });
      await app.waitFor('id:chat-setup', { timeout: 20000 });
      expect(app.shows('id:chat-setup-provider')).toBe(true);
      expect(app.shows('id:chat-setup-key')).toBe(true);
      // nothing to send to yet: what is typed waits
      await app.type('id:composer', 'hello');
      expect(app.enabled('id:send')).toBe(false);
      // a key is needed before Connect does anything
      expect(app.enabled('id:chat-setup-connect')).toBe(false);
      await app.screenshot(out(`chat-setup-${lang}-${colorScheme}`));
      // the models by maker on the left, as Tobs' model menu: GPT's, each saying the service it comes through
      await app.press('id:chat-setup-provider');
      await app.waitFor('id:chat-setup-families', { timeout: 3000 });
      await app.screenshot(out(`chat-setup-picker-all-${lang}-${colorScheme}`));
      await app.press('id:chat-setup-family-openai');
      await app.wait(300);
      await app.screenshot(out(`chat-setup-picker-gpt-${lang}-${colorScheme}`));
      await app.press('text:gpt-5.5 >> nth=0');
      await app.wait(300);
      expect(app.shows('id:chat-setup-families')).toBe(false);
      expect(app.texts().some((t) => t.startsWith('gpt-5.5 · '))).toBe(true);
      await app.screenshot(out(`chat-setup-picked-${lang}-${colorScheme}`));
    }, 60000);
