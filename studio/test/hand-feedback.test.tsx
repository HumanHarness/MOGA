// The person's notes wait in a batch (hand-feedback.tsx): 交给 Agent · n by 批注 counts them and opens the list, where one
// is sent on its own or deleted, and two buttons send the batch: to agents outside MOGA (the inbox, with none waiting)
// and, with the built-in agent, to its conversation as one message quoting them.
// nsh test --target web test/hand-feedback.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { quiet } from './place';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN', send: 'enter' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const RUN = Date.now().toString(36);

const storage = (chat: boolean) => ({
  'moga.ask-analytics': 'off',
  'moga.settings': ZH,
  'moga.launcher': 'off',
  ...(chat ? {} : { 'moga.chat-agent-choice': 'mcp' }),
  'moga.toolbar-at': JSON.stringify({ x: 4000, b: 4000 }),
});
type App = Awaited<ReturnType<typeof open>>;
async function note(app: App, t: string, words: string) {
  await app.clear('id:clock');
  await app.type('id:clock', t);
  await app.submit('id:clock');
  await app.keyboard.press('c');
  await openWords(app, 5000);
  await app.waitFor('id:toolbar-draft', { timeout: 5000 });
  await app.type('id:toolbar-draft', words);
  await app.press('id:toolbar-send');
  await app.waitUntil(() => app.value('id:toolbar-draft') === '', { timeout: 5000 });
  await app.keyboard.press('escape');
}

/** Starts with nothing kept: a batch an earlier run left is handed over first. */
async function handLeft(app: App) {
  if (!app.texts().some((x) => x.startsWith('交给 Agent · '))) return;
  await app.press('id:hand-feedback');
  await app.press('id:batch-send-all');
  await app.waitFor('label:批注记录', { timeout: 5000 });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`notes wait in a batch: one sent alone, one deleted, the rest to the inbox (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { width: 1440, height: 900, colorScheme, network: 'live', locale: 'zh-CN', storage: storage(false) });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await quiet(app);
    await handLeft(app);
    // nothing kept: the list of what was sent, by its icon
    await app.waitFor('label:批注记录', { timeout: 5000 });
    await app.screenshot(out(`hand-feedback-none-${colorScheme}`));
    for (const [i, t] of ['1.2', '3', '4.5'].entries()) await note(app, t, `第 ${i + 1} 条 ${colorScheme} ${RUN}`);
    await app.waitUntil(() => app.texts().includes('交给 Agent · 3'), { timeout: 5000 });
    await app.wait(300);
    await app.screenshot(out(`hand-feedback-${colorScheme}`));
    // the button only opens the list
    await app.press('id:hand-feedback');
    await app.waitFor('id:batch-popup', { timeout: 5000 });
    expect(app.texts().includes('交给 Agent · 3')).toBe(true);
    expect(app.texts().includes('外部 Agent')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`hand-batch-${colorScheme}`));
    // the first sent on its own, the second deleted
    await app.press('id:batch-popup >> label:只把这一条交给外部 Agent >> nth=0');
    await app.waitUntil(() => app.texts().includes('待发送 · 2'), { timeout: 5000 });
    await app.press('id:batch-popup >> label:删除这条批注 >> nth=0');
    await app.waitUntil(() => app.texts().includes('待发送 · 1'), { timeout: 5000 });
    await app.press('id:batch-send-all');
    await app.waitFor('label:批注记录', { timeout: 5000 });
    // what was sent is listed, with whether an agent read it
    await app.press('id:hand-feedback');
    await app.waitFor('id:batch-popup', { timeout: 5000 });
    await app.waitUntil(() => app.texts().some((x) => x.includes(`第 1 条 ${colorScheme} ${RUN}`)), { timeout: 5000 });
    expect(app.texts().some((x) => x.includes(`第 2 条 ${colorScheme} ${RUN}`))).toBe(false);
    await app.wait(300);
    await app.screenshot(out(`hand-sent-${colorScheme}`));
  }, 90000);

  test(`with the built-in agent the batch is sent to the conversation (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { width: 1440, height: 900, colorScheme, network: 'live', locale: 'zh-CN', storage: storage(true) });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await quiet(app);
    await handLeft(app);
    // a conversation of its own, so the batch is not held back behind a reply still running
    await app.press('id:new-chat');
    // a note is kept, never quoted as it is written
    await note(app, '2', `进 chat ${colorScheme} ${RUN}`);
    expect(app.count('id:draft-chip')).toBe(0);
    await app.waitUntil(() => app.texts().includes('交给 Agent · 1'), { timeout: 5000 });
    await app.press('id:hand-feedback');
    // two buttons, each to its own: the built-in agent, and agents outside MOGA (here none waits: the inbox)
    await app.waitUntil(() => app.texts().includes('内置 Agent') && app.texts().includes('外部 Agent'), { timeout: 5000 });
    await app.wait(300);
    await app.screenshot(out(`hand-two-${colorScheme}`));
    // each says on hover where it goes
    await app.hover('id:batch-send-all');
    await app.waitUntil(() => app.texts().some((x) => x.startsWith('交给外部 Agent（MCP、CLI）')), { timeout: 5000 });
    await app.wait(300);
    await app.screenshot(out(`hand-leave-hint-${colorScheme}`));
    await app.hover('id:batch-to-chat');
    await app.waitUntil(() => app.texts().some((x) => x.startsWith('交给内置 Agent：')), { timeout: 5000 });
    await app.press('id:batch-to-chat');
    // sent as one message that quotes it, not left in the composer
    await app.waitUntil(() => app.texts().includes('看看这 1 条批注'), { timeout: 5000 });
    expect(app.count('id:draft-chip')).toBe(0);
    await app.wait(300);
    await app.screenshot(out(`hand-chat-${colorScheme}`));
  }, 90000);
}
