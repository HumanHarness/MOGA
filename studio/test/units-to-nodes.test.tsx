// A text turned into nodes from its 逐字动画 group's menu (docs/decisions/text-animators.md §6), on the web target: in
// `type`, the title's group name right-clicked offers 转为逐字节点 and 转为轮廓; the first makes the title a <Units>
// row with the text and its unit child in it, the 逐字动画 group gone; undone, the second wraps it in an <Outline>; undone
// again, the title is as the seed wrote it. Pictures land in out/studio-nsh/units-to-nodes-*.png.
// Against a running `moga serve` with the seeded demo and its text animators (node scripts/studio-seed.ts --units):
// nsh test --target web test/units-to-nodes.test.tsx
import { expect, open, test, type App } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

/** The preview cannot draw on a machine without a GPU; its notice would cover the timeline. */
async function quiet(app: App) {
  if (app.layout('id:error-notice-close')) await app.press('id:error-notice-close');
}

/** The title's 逐字动画 group's menu, open. */
async function groupMenu(app: App) {
  await app.waitFor('id:timeline-open-title', { timeout: 10000 });
  await quiet(app);
  if (!app.layout('id:timeline-units-name-title')) await app.press('id:timeline-open-title');
  await app.waitFor('id:timeline-units-name-title', { timeout: 10000 });
  await app.rightClick('id:timeline-units-name-title');
  await app.waitFor('id:menu-timeline-units-to-nodes-title', { timeout: 5000 });
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`a text's animator turns into unit nodes or a glyph path (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1400,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
      },
    });
    await app.waitFor('id:rail-timeline', { timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'type');
    await app.waitFor('id:palette-row-composition:type', { timeout: 5000 });
    await app.press('id:palette-row-composition:type');
    await app.press('id:rail-timeline');
    await groupMenu(app);
    expect(app.layout('id:menu-timeline-units-to-outline-title')).not.toBeNull();
    await app.wait(400);
    await app.screenshot(out(`units-to-nodes-menu-${colorScheme}`));
    // unit nodes: a <Units> row holding the text and its unit child, no 逐字动画 group left
    await app.press('id:menu-timeline-units-to-nodes-title');
    await app.waitFor('id:timeline-open-title-units', { timeout: 8000 });
    await app.press('id:timeline-open-title-units');
    await app.waitFor('id:timeline-clip-title-units/title-unit', { timeout: 8000 });
    expect(app.layout('id:timeline-units-name-title')).toBeNull();
    await app.wait(600);
    await quiet(app);
    await app.screenshot(out(`units-to-nodes-units-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:timeline-open-title-units'), { timeout: 8000 });
    // an outline around it
    await groupMenu(app);
    await app.press('id:menu-timeline-units-to-outline-title');
    await app.waitFor('id:timeline-open-title-outline', { timeout: 8000 });
    await app.press('id:timeline-open-title-outline');
    await app.waitFor('id:timeline-clip-title-outline/title', { timeout: 8000 });
    await app.wait(600);
    await quiet(app);
    await app.screenshot(out(`units-to-nodes-outline-${colorScheme}`));
    // the title as the seed wrote it, for the next run
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:timeline-open-title-outline'), { timeout: 8000 });
    await app.waitFor('id:timeline-open-title', { timeout: 8000 });
  }, 120000);
