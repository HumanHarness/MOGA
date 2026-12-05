// The slogan where the Studio greets a person: the home screen (launcher) and the empty conversation, light and dark,
// in Chinese and English. Against `pnpm serve` (a model ready) on 8790; pictures land in out/studio-nsh/.
import { open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;
const LANGS = { zh: 'zh-CN', en: 'en-US' } as const;

for (const [lang, locale] of Object.entries(LANGS))
  for (const colorScheme of ['light', 'dark'] as const) {
    const storage = (extra: Record<string, string> = {}) => ({
      'moga.ask-analytics': 'off',
      'moga.settings': JSON.stringify({ ui: locale }),
      'moga.onboarded': '1',
      'moga.seen-version': '99.0.0',
      ...extra,
    });
    test(`home screen (${lang}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', { locale, width: 1280, height: 800, colorScheme, network: 'live', storage: storage() });
      await app.waitFor('id:launch-logo', { timeout: 20000 });
      await app.wait(2500);
      await app.screenshot(out(`slogan-home-${lang}-${colorScheme}`));
    });
    test(`empty chat (${lang}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', { locale, width: 1280, height: 800, colorScheme, network: 'live', storage: storage({ 'moga.launcher': 'off' }) });
      await app.waitFor('id:stage-ready', { timeout: 20000 });
      if (!app.shows('id:new-chat')) await app.press('id:rail-chat');
      await app.press('id:new-chat');
      await app.waitFor('id:chat-empty', { timeout: 5000 });
      await app.wait(800);
      await app.screenshot(out(`slogan-chat-${lang}-${colorScheme}`));
    });
  }
