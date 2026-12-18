import { openHistoryMenu } from './place';
// Operations in the Studio's language (issue 1820, test/operation-words.test.ts checks every one has words), on the web
// target: a reply's tool cards in the chat name the operations it ran (添加摄像机, 改元素, 删除关键帧), and the history
// names each version by what made it. Pictures land in out/studio-nsh/operation-words-*.png.
// Against a running `moga serve` on its default port whose project is the Studio seed with compositions/props.tsx (as in
// attr-labels.test.tsx), changed by add_camera, add_null, set_tsx_attrs, delete_keyframes and trim_elements, and whose
// demo conversation's reply lists those calls: nsh test --target web test/operation-words.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`operation names in Chinese on tool cards and in the history (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:rail-timeline', { timeout: 30000 });
    await app.waitFor('id:reply-work-toggle', { timeout: 10000 });
    await app.press('id:reply-work-toggle');
    if (app.shows('id:tool-call-group-toggle')) await app.press('id:tool-call-group-toggle');
    await app.wait(600);
    for (const word of ['添加摄像机', '改元素', '删除关键帧', '修剪元素', '设置父级']) expect(app.shows(`text:${word}`)).toBe(true);
    expect(app.shows('text:edit_elements')).toBe(false);
    await app.screenshot(out(`operation-words-chat-${colorScheme}`));
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'props');
    await app.waitFor('id:palette-row-composition:props', { timeout: 5000 });
    await app.press('id:palette-row-composition:props');
    await app.wait(1500);
    await openHistoryMenu(app);
    await app.waitFor('id:history-popup', { timeout: 5000 });
    await app.wait(800);
    for (const word of ['添加摄像机', '删除关键帧']) expect(app.shows(`text:${word}`)).toBe(true);
    await app.screenshot(out(`operation-words-history-${colorScheme}`));
  }, 120000);
