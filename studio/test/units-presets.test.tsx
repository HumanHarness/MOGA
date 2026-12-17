// A named animator from the 逐字动画 header's + (docs/decisions/text-animators.md §6), on the web target: in `type`, the
// title's + offers the presets under its unit values; 弹出 replaces the title's rise and fade with a pop (scale and
// fade) at the playhead, and 上升 brings the rise back with the mask on. Pictures land in out/studio-nsh/units-presets-*.png.
// Against a running `moga serve` with the seeded demo and its text animators (node scripts/studio-seed.ts --units):
// nsh test --target web test/units-presets.test.tsx (it ends with the title rising, not as it began).
import { expect, open, test, type App } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

/** Scrolls the timeline's rows until `id` sits near the top of the panel. */
async function bringUp(app: App, id: string) {
  const row = app.layout(`id:${id}`)!;
  const pane = app.layout('id:timeline-scroll')!;
  const by = row.y - pane.y - 8;
  if (Math.abs(by) > 4) await app.scroll('id:timeline-scroll', by);
  await app.wait(200);
}

/** The preview cannot draw on a machine without a GPU; its notice would cover the timeline. */
async function quiet(app: App) {
  if (app.layout('id:error-notice-close')) await app.press('id:error-notice-close');
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`a preset from + replaces a text's animator (${colorScheme})`, async () => {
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
    await app.waitFor('id:timeline-open-title', { timeout: 10000 });
    await quiet(app);
    await app.press('id:timeline-open-title');
    await app.waitFor('id:timeline-units-head-title', { timeout: 10000 });
    await bringUp(app, 'timeline-key-head-title-y');
    await app.press('id:timeline-units-add-title');
    await app.waitFor('id:timeline-units-preset-title-pop', { timeout: 5000 });
    await app.wait(400);
    await quiet(app);
    await app.screenshot(out(`units-presets-menu-${colorScheme}`));
    // a pop: scale and fade, the rise gone
    await app.press('id:timeline-units-preset-title-pop');
    await app.waitFor('id:timeline-key-head-title-unitScale', { timeout: 8000 });
    await app.waitUntil(() => !app.layout('id:timeline-key-head-title-unitY'), { timeout: 8000 });
    expect(app.layout('id:timeline-key-head-title-unitOpacity')).not.toBeNull();
    await app.wait(600);
    await quiet(app);
    await app.screenshot(out(`units-presets-pop-${colorScheme}`));
    // a rise again, in its line's mask: the title as the seed wrote it, near enough for the next run
    await app.press('id:timeline-units-add-title');
    await app.waitFor('id:timeline-units-preset-title-rise', { timeout: 5000 });
    await app.press('id:timeline-units-preset-title-rise');
    await app.waitFor('id:timeline-key-head-title-unitY', { timeout: 8000 });
    await app.waitUntil(() => !app.layout('id:timeline-key-head-title-unitScale'), { timeout: 8000 });
  }, 120000);
