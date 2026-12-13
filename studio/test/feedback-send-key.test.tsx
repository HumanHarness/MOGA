// The selection toolbar's words are noted (记下) by the chat's send key (Settings › Agent): Enter, or Ctrl/⌘+Enter with Enter
// starting a line. (An Enter that confirms what an input method composes notes nothing: the same guard as the composer's,
// test/composer-ime.test.tsx; the toolbar needs the stage, which only the web target has.) nsh test --target web
// test/feedback-send-key.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { quiet } from './place';

import { openWords } from './words';
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const settings = (send: 'enter' | 'mod-enter') => JSON.stringify({ ui: 'zh-CN', send });

async function toolbar(send: 'enter' | 'mod-enter', colorScheme: 'light' | 'dark' = 'light') {
  const app = await open('../App.tsx', {
    width: 1440,
    height: 900,
    colorScheme,
    network: 'live',
    locale: 'zh-CN',
    // the toolbar's send is 批注 by default, so the key notes it rather than starting an agent
    storage: {
      'moga.ask-analytics': 'off',
      'moga.settings': settings(send),
      'moga.launcher': 'off',
    },
  });
  await app.waitFor('id:stage-ready', { timeout: 20000 });
  await quiet(app);
  await app.press('id:element-row-intro');
  await openWords(app, 5000);
  await app.waitFor('id:toolbar-draft', { timeout: 5000 });
  return app;
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`Enter notes it when Enter sends; Shift+Enter starts a line (${colorScheme})`, async () => {
    const app = await toolbar('enter', colorScheme);
    await app.type('id:toolbar-draft', '节奏');
    await app.keyboard.press('shift+enter');
    await app.type('id:toolbar-draft', '太快');
    await app.wait(300);
    // two lines: the words' editor reads its blocks back without a separator, so the field's height says it
    expect(app.value('id:toolbar-draft')).toBe('节奏太快');
    expect(app.layout('id:toolbar-draft')!.height).toBeGreaterThan(56);
    await app.screenshot(out(`feedback-send-key-${colorScheme}`));
    await app.keyboard.press('enter');
    await app.waitUntil(() => app.value('id:toolbar-draft') === '', { timeout: 3000 });
  }, 60000);

test('Ctrl/⌘+Enter notes it when it sends; Enter starts a line', async () => {
  const app = await toolbar('mod-enter');
  await app.type('id:toolbar-draft', '节奏');
  await app.keyboard.press('enter');
  await app.type('id:toolbar-draft', '太快');
  await app.wait(300);
  expect(app.value('id:toolbar-draft')).toBe('节奏太快');
  expect(app.layout('id:toolbar-draft')!.height).toBeGreaterThan(56);
  await app.keyboard.press('mod+enter');
  await app.waitUntil(() => app.value('id:toolbar-draft') === '', { timeout: 3000 });
}, 60000);

for (const verdict of ['good', 'bad'] as const)
  test(`a ${verdict} mark needs words before it can be sent`, async () => {
    const app = await toolbar('enter');
    const marks = () => app.requests().filter((r) => r.url.endsWith('/api/ops/mark_example'));
    await app.press(`id:toolbar-${verdict}`);
    expect(app.enabled('id:toolbar-send')).toBe(false);
    await app.type('id:toolbar-draft', '   ');
    await app.keyboard.press('enter');
    expect(app.enabled('id:toolbar-send')).toBe(false);
    expect(marks().length).toBe(0);
    await app.type('id:toolbar-draft', '看这个动作');
    await app.waitUntil(() => app.enabled('id:toolbar-send'));
    await app.press('id:toolbar-send');
    await app.waitUntil(() => app.value('id:toolbar-draft') === '');
    expect(marks().length).toBe(1);
    const body = JSON.parse(marks()[0]!.body!);
    expect(body.scope).toBe('element');
    expect(body.element).toBe('intro');
    expect(body.layer).toBeUndefined();
    expect(body.held).toBe(true);
    expect(body.verdict).toBe(verdict);
    expect(body.note).toBe('看这个动作');
  }, 60000);
