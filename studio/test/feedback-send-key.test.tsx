// The feedback card's words are noted (记下) by the chat's send key (Settings › Agent): Enter, or Ctrl/⌘+Enter with Enter
// starting a line. (An Enter that confirms what an input method composes notes nothing: the same guard as the composer's,
// test/composer-ime.test.tsx; the card needs the stage, which only the web target has.) nsh test --target web
// test/feedback-send-key.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { pickOnFrame, SEEDED } from './place';

const out = (name: string) => `../out/studio-nsh/${name}.png`;
const settings = (send: 'enter' | 'mod-enter') => JSON.stringify({ ui: 'zh-CN', send });

async function card(send: 'enter' | 'mod-enter', colorScheme: 'light' | 'dark' = 'light') {
  const app = await open('../App.tsx', {
    width: 1440,
    height: 900,
    colorScheme,
    network: 'live',
    locale: 'zh-CN',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': settings(send), 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage-ready', { timeout: 20000 });
  // a pick no longer opens the 反馈与历史 panel: the card is in it
  if (!app.shows('id:history')) await app.press('id:rail-history');
  await pickOnFrame(app, SEEDED.cta);
  await app.waitFor('id:feedback-draft', { timeout: 5000 });
  return app;
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`Enter notes it when Enter sends; Shift+Enter starts a line (${colorScheme})`, async () => {
    const app = await card('enter', colorScheme);
    await app.type('id:feedback-draft', '节奏');
    await app.keyboard.press('shift+enter');
    await app.type('id:feedback-draft', '太快');
    await app.wait(300);
    expect(app.value('id:feedback-draft')).toBe('节奏\n太快');
    await app.screenshot(out(`feedback-send-key-${colorScheme}`));
    await app.keyboard.press('enter');
    await app.waitUntil(() => app.value('id:feedback-draft') === '', { timeout: 3000 });
    expect(app.texts().some((t) => t.includes('太快'))).toBe(true);
  }, 60000);

test('Ctrl/⌘+Enter notes it when it sends; Enter starts a line', async () => {
  const app = await card('mod-enter');
  await app.type('id:feedback-draft', '节奏');
  await app.keyboard.press('enter');
  await app.type('id:feedback-draft', '太快');
  await app.wait(300);
  expect(app.value('id:feedback-draft')).toBe('节奏\n太快');
  await app.keyboard.press('mod+enter');
  await app.waitUntil(() => app.value('id:feedback-draft') === '', { timeout: 3000 });
}, 60000);
