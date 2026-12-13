// What goes along with a message sits in its words as chips (as Cursor's composer has it): a comment just made waits
// there as one, an @ pick puts one where the @ was typed, Backspace deletes one like a character, and a message of chips alone can be sent.
// nsh test --target web test/chips.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { quiet } from './place';

import { openWords } from './words';
// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
const chips = 'id:composer >> id:draft-chip';

for (const colorScheme of ['light', 'dark'] as const)
  test(`references are chips in the words (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // a comment made on the timeline goes into the composer as a chip of what and when
    await quiet(app);
    // notes an earlier run kept are dropped, so the batch handed below is this one note
    while (app.texts().some((x) => x.startsWith('交给 Agent · '))) {
      if (!app.shows('id:batch-popup')) await app.press('id:hand-feedback');
      const left = app.texts().find((x) => x.startsWith('交给 Agent · '));
      await app.press('id:batch-popup >> label:删除这条批注 >> nth=0');
      await app.waitUntil(() => app.texts().find((x) => x.startsWith('交给 Agent · ')) !== left, { timeout: 5000 });
    }
    if (app.shows('id:batch-popup')) await app.keyboard.press('escape');
    await app.clear('id:clock');
    await app.type('id:clock', '6.2');
    await app.submit('id:clock');
    await app.keyboard.press('c');
    await openWords(app, 5000);
    await app.waitFor('id:toolbar-draft', { timeout: 5000 });
    await app.type('id:toolbar-draft', `按钮太挤 ${colorScheme}`);
    // the send key keeps the note; handed to the chat, it waits in the composer as a quote
    await app.keyboard.press('enter');
    await app.waitUntil(() => app.value('id:toolbar-draft') === '', { timeout: 5000 });
    await app.keyboard.press('escape');
    await app.press('id:hand-feedback');
    await app.press('id:batch-to-chat');
    await app.waitFor('label:引用 teaser · 0:06.2', { timeout: 10000 });
    // a thing one can see shows its frame over the words too
    await app.waitFor('id:draft-previews >> id:draft-preview', { timeout: 15000 });
    // words around it, and an @ pick put where the @ was typed
    await app.type('id:composer', '这里');
    await app.type('id:composer', ' @cta');
    await app.waitFor('id:suggestions', { timeout: 5000 });
    await app.press('id:suggestions >> label:@cta');
    await app.waitUntil(() => app.count(chips) === 2, { timeout: 8000 });
    expect(app.shows('id:suggestions')).toBe(false);
    await app.type('id:composer', '再松一点');
    await app.wait(300);
    await app.screenshot(out(`chips-${colorScheme}`));
    // Backspace takes the words back, then the chip before them as one character
    for (let i = 0; i < 5; i++) await app.keyboard.press('Backspace');
    expect(app.count(chips)).toBe(2);
    await app.keyboard.press('Backspace');
    await app.waitUntil(() => app.count(chips) === 1, { timeout: 3000 });
    expect(app.shows('label:引用 teaser · 0:06.2')).toBe(true);
    // chips alone can be sent: send is on with no words typed
    expect(app.enabled('id:send')).toBe(true);
  }, 90000);
