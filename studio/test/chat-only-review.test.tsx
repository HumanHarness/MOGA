// Looking through a change with no preview on screen: History draws its own frames only where it is a section of its
// own (a phone; on the desktop it is in the preview header), and there an element picked plays its own stretch over and
// over (stopped with the play button); a step of one element opens on that element. In the chat-only layout (仅对话) a
// reply's change plays in frames under it, the composition's tab in compare mode, and their ✕ leaves compare mode with
// the tab still open; the composer has a + for files, and says so while the conversation is empty.
// nsh test --target web test/chat-only-review.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts, on 8790).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const CHAT_ONLY = JSON.stringify({
  layout: {
    t: 'split',
    id: 'root',
    axis: 'row',
    kids: [
      { t: 'stack', id: 'a', tabs: ['chat'] },
      { t: 'stack', id: 'b', tabs: ['library'] },
    ],
  },
});
// a step that changed the end logo alone
const ONE = '结尾 logo 放大到 260，看得清';

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a step of one element opens on it, looping its stretch (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 393,
      height: 852,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.phone': 'on',
      },
    });
    await app.waitFor('id:phone', { timeout: 20000 });
    await app.waitFor('id:chat-pane', { timeout: 20000 });
    await app.press('id:phone-chat-close');
    await app.press('id:phone-tab-history');
    await app.waitFor(`id:history >> text:${ONE}`, { timeout: 20000 });
    await app.press(`id:history >> text:${ONE}`);
    await app.waitFor('id:compare-inline', { timeout: 10000 });
    // the one element is looked at at once, and its stretch loops
    await app.waitFor('id:compare-inline-span', { timeout: 10000 });
    await app.waitFor('id:compare-inline-loop', { timeout: 5000 });
    await app.waitUntil(() => app.shows('label:暂停'), { timeout: 5000 });
    await app.wait(2500);
    await app.screenshot(out(`chat-only-loop-${colorScheme}`));
    // the play button stops it
    await app.press('id:compare-inline-play');
    await app.waitUntil(() => !app.shows('label:暂停'), { timeout: 3000 });
    expect(app.shows('id:compare-inline-span')).toBe(true);
  }, 90000);
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`a reply's frames in the chat; their ✕ leaves compare mode, the composition's tab stays (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.layout.v2': CHAT_ONLY,
      },
    });
    await app.waitFor('id:sessions', { timeout: 20000 });
    await app.press('id:sessions');
    await app.waitFor('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃', { timeout: 10000 });
    await app.wait(500);
    await app.press('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');
    await app.waitFor('id:turn-changes-mdemo02', { timeout: 15000 });
    await app.press('id:turn-changes-mdemo02');
    // no preview on screen: the frames under the reply, the preview not brought up
    await app.waitFor('id:turn-frames-mdemo02', { timeout: 15000 });
    expect(app.shows('id:panel-preview')).toBe(false);
    await app.wait(2500);
    await app.screenshot(out(`chat-only-frames-${colorScheme}`));
    await app.press('id:turn-frames-close');
    await app.waitUntil(() => !app.shows('id:turn-frames-mdemo02'), {
      timeout: 5000,
    });
    // the preview again: the composition's tab is still open, out of compare mode
    await app.press('id:rail-preview');
    await app.waitFor('id:tab-handle-composition-teaser', { timeout: 10000 });
    expect(app.shows('id:stage-before')).toBe(false);
  }, 90000);

// the composer last: its new conversation is the one the app opens on afterwards
for (const colorScheme of ['light', 'dark'] as const)
  test(`the composer offers + for files (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.layout.v2': CHAT_ONLY,
      },
    });
    await app.waitFor('id:composer-add', { timeout: 20000 });
    expect(app.shows('id:panel-preview')).toBe(false);
    await app.press('id:new-chat');
    await app.wait(800);
    await app.screenshot(out(`chat-only-composer-add-${colorScheme}`));
  }, 60000);
