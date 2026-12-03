// The chat-only layout (仅对话): the conversation, with 反馈与历史 at its right and no preview. With no preview on screen, a change picked in 反馈与历史 is seen
// there, before and after, with a play button and bar of its own; once the preview shows, the frames are drawn there
// and not twice. Dropping files is in chat-only-drop.test.tsx (drops run on the desktop targets).
// nsh test --target web test/chat-only.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts, on 8790).
import { open, test } from 'nsh/test';
import { compareSetting } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
// the demo's agent remakes the teaser and makes the end logo bigger: a step to look at
const STEP = '换成实拍素材、纹理和光效，镜头慢推';

for (const colorScheme of ['light', 'dark'] as const)
  test(`chat only: a change before and after in the history (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:chat-pane', { timeout: 20000 });
    // the 仅对话 preset, from Settings › 面板
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-panels');
    await app.screenshot(out(`chat-only-presets-${colorScheme}`));
    await app.press('id:preset-chat');
    await app.press('id:settings-close');
    await app.waitUntil(() => !app.shows('id:panel-preview') && !app.shows('id:settings-screen'), { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`chat-only-${colorScheme}`));
    // the history at the right: a step picked shows its frames in the panel
    await app.waitFor('id:history', { timeout: 10000 });
    await app.press(`text:${STEP}`);
    await app.waitFor('id:compare-inline', { timeout: 10000 });
    await app.waitFor('id:stage-before', { timeout: 10000 });
    await app.waitFor('id:stage-after', { timeout: 10000 });
    await app.wait(3000);
    await app.screenshot(out(`chat-only-history-${colorScheme}`));
    await compareSetting(app, 'look-wipe');
    await app.wait(2500);
    await app.screenshot(out(`chat-only-history-wipe-${colorScheme}`));
    // the preview opened: the frames are drawn there, not twice
    await app.press('id:rail-preview');
    await app.waitFor('id:panel-preview', { timeout: 10000 });
    await app.waitUntil(() => !app.shows('id:compare-inline'), { timeout: 5000 });
  }, 120000);

test('a chat-only layout read at launch keeps the preview away', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.settings': ZH,
      'moga.launcher': 'off',
      'moga.layout.v2': JSON.stringify({
        layout: {
          t: 'split',
          id: 'root',
          axis: 'row',
          kids: [
            { t: 'stack', id: 'a', tabs: ['chat'] },
            { t: 'stack', id: 'b', tabs: ['history'] },
          ],
        },
      }),
    },
  });
  await app.waitFor('id:chat-pane', { timeout: 20000 });
  await app.wait(3000);
  if (app.shows('id:panel-preview')) throw new Error('the preview came back over the conversation');
  await app.screenshot(out('chat-only-launch-light'));
}, 60000);
