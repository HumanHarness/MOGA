// The person's notes wait in a batch (hand-feedback.tsx): 交给 Agent · n by 批注 counts them and opens the list, where one
// is sent on its own or deleted, and two buttons send the batch: to agents outside MOGA (the inbox, with none waiting)
// and, with the chat on the rail, to the built-in agent, into the composer as quotes.
// nsh test --target web test/hand-feedback.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';
import { quiet } from './place';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN', send: 'enter' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const RUN = Date.now().toString(36);

const storage = (chat: boolean) => ({
  'moga.settings': ZH,

  ...(chat ? {} : { 'moga.rail-hidden': JSON.stringify(['chat']) }),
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
  // the notes are read as the composition opens: until then none shows as left
  await app.settled();
  if (!app.texts().some((x) => x.startsWith('交给 Agent · '))) return;
  await app.press('id:hand-feedback');
  await app.press('id:batch-send-all');
  await app.waitFor('label:批注记录', { timeout: 5000 });
  await app.press('id:hand-feedback'); // no agent waits: the list stayed open on what was handed
}

for (const colorScheme of THEMES) {
  test(`notes wait in a batch: one sent alone, one deleted, the rest to the inbox (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { width: 1440, height: 900, colorScheme, locale: 'zh-CN', storage: storage(false) });
    await app.staged({ timeout: 20000 });
    await quiet(app);
    await handLeft(app);
    // nothing kept: the list of what was sent, by its icon
    await app.waitFor('label:批注记录', { timeout: 5000 });
    await app.screenshot(out(`hand-feedback-none-${colorScheme}`));
    for (const [i, t] of ['1.2', '3', '4.5'].entries()) {
      await note(app, t, `第 ${i + 1} 条 ${colorScheme} ${RUN}`);
      // the first of a batch says it went to no agent yet
      expect(app.shows('id:kept-first')).toBe(!i);
    }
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
    // with no agent waiting the list stays, on what was sent, with what to tell the agent
    await app.waitFor('id:batch-nudge', { timeout: 5000 });
    expect(app.shows('id:batch-popup')).toBe(true);
    await app.waitUntil(() => app.texts().some((x) => x.includes(`第 1 条 ${colorScheme} ${RUN}`)), { timeout: 5000 });
    expect(app.texts().some((x) => x.includes(`第 2 条 ${colorScheme} ${RUN}`))).toBe(false);
    await app.wait(300);
    await app.screenshot(out(`hand-sent-${colorScheme}`));
  }, 90000);

  test(`with the chat on the rail the batch goes into the composer (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { width: 1440, height: 900, colorScheme, locale: 'zh-CN', storage: storage(true) });
    await app.staged({ timeout: 20000 });
    await quiet(app);
    await handLeft(app);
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
    await app.waitUntil(() => app.texts().some((x) => x.startsWith('交给你自己的 Agent')), { timeout: 5000 });
    await app.wait(300);
    await app.screenshot(out(`hand-leave-hint-${colorScheme}`));
    await app.hover('id:batch-to-chat');
    await app.waitUntil(() => app.texts().some((x) => x.startsWith('交给内置 Agent：')), { timeout: 5000 });
    await app.press('id:batch-to-chat');
    await app.waitUntil(() => app.count('id:draft-chip') === 1, { timeout: 5000 });
    // in the composer is not sent yet
    expect(app.shows('id:draft-unsent')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`hand-chat-${colorScheme}`));
  }, 90000);
}

test('a press on a note is kept while the list is read again under it', async () => {
  const app = await open('./hand-feedback-entry.tsx', { width: 1440, height: 900, colorScheme: 'light', locale: 'zh-CN', storage: storage(false) });
  await app.staged({ timeout: 20000 });
  await quiet(app);
  await handLeft(app);
  await note(app, '1.2', `按住 ${RUN}`);
  await note(app, '3', `留下 ${RUN}`);
  await app.waitUntil(() => app.texts().includes('交给 Agent · 2'), { timeout: 5000 });
  await app.press('id:hand-feedback');
  await app.waitFor('id:batch-popup', { timeout: 5000 });
  await app.wait(300);
  await app.dragAndHold('id:batch-popup >> label:删除这条批注 >> nth=0', { x: 0, y: 0 }, { hold: 50 });
  await app.keyboard.press('f6');
  await app.waitUntil(() => [`按住 ${RUN}，改过`, `留下 ${RUN}，改过`].every((x) => app.texts().includes(x)), { timeout: 10000 });
  await app.drop();
  await app.waitUntil(() => app.texts().includes('待发送 · 1'), { timeout: 5000 });
  expect(app.texts().includes(`按住 ${RUN}，改过`)).toBe(false);
}, 90000);

test('a bad mark kept with its words waits in the batch too', async () => {
  const app = await open('../App.tsx', { width: 1440, height: 900, colorScheme: 'light', locale: 'zh-CN', storage: storage(false) });
  await app.staged({ timeout: 20000 });
  await quiet(app);
  await handLeft(app);
  await app.keyboard.press('c');
  await openWords(app, 5000);
  await app.type('id:toolbar-draft', `不好 ${RUN}`);
  await app.press('id:toolbar-bad');
  await app.press('id:toolbar-send');
  await app.waitUntil(() => app.texts().includes('交给 Agent · 1'), { timeout: 10000 });
}, 90000);

test('the list stays open on what was handed, the answer late', async () => {
  const app = await open('./hand-feedback-entry.tsx', { width: 1440, height: 900, colorScheme: 'light', locale: 'zh-CN', storage: storage(false) });
  await app.staged({ timeout: 20000 });
  await quiet(app);
  await handLeft(app);
  await note(app, '1.2', `交出 ${RUN}`);
  await app.waitUntil(() => app.texts().includes('交给 Agent · 1'), { timeout: 5000 });
  await app.keyboard.press('f7');
  await app.press('id:hand-feedback');
  await app.waitFor('id:batch-popup', { timeout: 5000 });
  await app.press('id:batch-send-all');
  await app.waitFor('label:批注记录', { timeout: 5000 });
  // past the answer kept back
  await app.wait(4000);
  expect(app.shows('id:batch-popup')).toBe(true);
}, 90000);
