// A reply as it happened: its thought, each tool on its own row by its name in the Studio's language and what it was
// about (or grouped, as Settings says), the text between
// them, and what the reply took; then the send key from Settings (Enter sends; Ctrl/⌘+Enter, and Enter starts a line),
// with Shift+Enter starting a line under either.
// Against `moga serve` with the seeded project (node scripts/studio-seed.ts): nsh test --target web test/chat-steps.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
/** The composer's placeholder: it shows while nothing is typed, as after a send. */
const EMPTY = '说说哪里好、哪里不好';
const empty = (app: { texts(): string[] }) => app.texts().some((t) => t.includes(EMPTY));
/** A message sent goes to a new conversation, so the seeded one stays as the other tests expect it. */
const fresh = async (settings = ZH) => {
  const app = await opened('light', settings);
  await app.press('id:new-chat');
  await app.waitFor('id:composer');
  return app;
};

const opened = async (colorScheme: 'light' | 'dark', settings = ZH, height = 900) => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height,
    colorScheme,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': settings, 'moga.launcher': 'off', 'moga.library-view': 'list' },
  });
  await app.waitFor('id:messages', { timeout: 20000 });
  await app.press('id:sessions');
  await app.press('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');
  await app.waitFor('id:messages', { timeout: 15000 });
  return app;
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`reply steps ${colorScheme}`, async () => {
    const app = await opened(colorScheme);
    // the default list: a finished reply's thoughts and a row per call above the answer, folded into the line over
    // them once it has answered (as Claude Code folds a turn); pressed, each call by its Chinese name with what it was about
    await app.waitFor('id:reply-work');
    expect(app.shows('id:thinking')).toBe(false);
    await app.press('id:reply-work-toggle >> nth=0');
    await app.waitFor('id:thinking');
    await app.waitFor('text:记录例子');
    await app.waitFor('text:改文档');
    await app.waitFor('text:改属性');
    await app.waitFor('text:检查');
    await app.waitFor('id:tool-call-about');
    expect(app.shows('text:×')).toBe(false);
    expect(app.shows('id:tool-call-group')).toBe(false);
    await app.waitFor('id:reply-stats');
    await app.wait(1500);
    await app.screenshot(out(`chat-steps-${colorScheme}`));
    // pressed, a row shows what the call was given
    await app.press('id:tool-call-press >> nth=0');
    await app.waitFor('id:tool-call-input');
    await app.press('id:reply-work-toggle >> nth=0');
    expect(app.shows('id:thinking')).toBe(false);
    await app.screenshot(out(`chat-folded-${colorScheme}`));
  }, 90000);

for (const colorScheme of ['light', 'dark'] as const)
  test(`reply steps grouped ${colorScheme}`, async () => {
    // Settings' other way: calls one after another that all look, or all change, fold into a group each
    const app = await opened(colorScheme, JSON.stringify({ ui: 'zh-CN', steps: 'groups' }));
    await app.waitFor('id:reply-work', { timeout: 10000 });
    await app.press('id:reply-work-toggle >> nth=0');
    await app.waitFor('id:thinking');
    await app.waitFor('id:tool-call-group');
    await app.screenshot(out(`chat-groups-${colorScheme}`));
    // the reply looks twice, then changes twice: the second group is its changes, with the elements they touched
    await app.press('id:tool-call-group-toggle >> nth=1');
    await app.waitFor('id:tool-call-elements');
    await app.wait(500);
    await app.screenshot(out(`chat-groups-open-${colorScheme}`));
  }, 90000);

for (const colorScheme of ['light', 'dark'] as const)
  test(`back to the end ${colorScheme}`, async () => {
    // a window short enough that the conversation scrolls
    const app = await opened(colorScheme, ZH, 600);
    await app.waitFor('id:reply-stats');
    // the reply's steps open, so there is more than the window holds
    await app.press('id:reply-work-toggle >> nth=0');
    await app.wait(1500);
    // scrolled back up, it stays there with a way back down; pressing it goes to the end again
    await app.scroll('id:messages', -2000);
    await app.waitFor('id:to-end', { timeout: 5000 });
    await app.screenshot(out(`chat-to-end-${colorScheme}`));
    await app.press('id:to-end');
    await app.wait(300);
    expect(app.shows('id:to-end')).toBe(false);
  }, 90000);

test('send key: Enter starts a line under Ctrl/⌘+Enter', async () => {
  const app = await opened('light', JSON.stringify({ ui: 'zh-CN', send: 'mod-enter' }));
  await app.type('id:composer', '第一行');
  await app.keyboard.press('Enter');
  await app.type('id:composer', '第二行');
  await app.wait(300);
  // still in the composer, on two lines: nothing was sent
  expect(app.shows('id:reply-streaming')).toBe(false);
  await app.screenshot(out('send-key-newline'));
}, 90000);

test('send key: Enter sends by default', async () => {
  const app = await fresh();
  await app.type('id:composer', '回车发出去');
  await app.keyboard.press('enter');
  // the words leave the composer (its placeholder is back) and stand in the conversation
  await app.waitUntil(() => empty(app) && app.texts().includes('回车发出去'), { timeout: 5000 });
}, 90000);

test('send key: Ctrl/⌘+Enter starts a line under Enter', async () => {
  const app = await opened('light');
  await app.type('id:composer', '第一行');
  await app.keyboard.press('mod+enter');
  await app.type('id:composer', '第二行');
  await app.wait(300);
  expect(app.shows('id:reply-streaming')).toBe(false);
  expect(app.texts().includes('第一行')).toBe(true);
  expect(app.texts().includes('第二行')).toBe(true);
}, 90000);

for (const send of ['enter', 'mod-enter'] as const)
  test(`send key: Shift+Enter starts a line under ${send}`, async () => {
    const app = await opened('light', JSON.stringify({ ui: 'zh-CN', send }));
    await app.type('id:composer', '第一行');
    await app.keyboard.press('shift+enter');
    await app.type('id:composer', '第二行');
    await app.wait(300);
    expect(app.shows('id:reply-streaming')).toBe(false);
    expect(app.texts().includes('第一行')).toBe(true);
    expect(app.texts().includes('第二行')).toBe(true);
  }, 90000);

test('send key: Ctrl/⌘+Enter sends under Ctrl/⌘+Enter', async () => {
  const app = await fresh(JSON.stringify({ ui: 'zh-CN', send: 'mod-enter' }));
  await app.type('id:composer', '组合键发出去');
  await app.keyboard.press('mod+enter');
  await app.waitUntil(() => empty(app) && app.texts().includes('组合键发出去'), { timeout: 5000 });
}, 90000);
