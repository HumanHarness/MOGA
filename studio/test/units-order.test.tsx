// The order and spread of a text's units from its 逐字动画 header (docs/decisions/text-animators.md §4), on the web
// target: in `type`, the title's header opens 顺序与分布; from the middle out its cascade ends sooner (3 steps of 8
// units, not 7), in random order it is as long as from the first and offers a reshuffle; from the first again takes the setting away. Pictures land in
// out/studio-nsh/units-order-*.png. Against a running `moga serve` with the seeded demo and its text animators
// (node scripts/studio-seed.ts --units): nsh test --target web test/units-order.test.tsx (it ends as it began).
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
  test(`a text's units go in the order and spread its header sets (${colorScheme})`, async () => {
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
    // the timeline needs no drawn stage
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
    // 8 units from the first: 7 steps of 0.06 s
    const before = app.layout('id:timeline-units-bar-title')!.width;
    await app.press('id:timeline-units-order-title');
    await app.waitFor('id:timeline-units-from-title-center', { timeout: 5000 });
    await app.wait(400);
    await quiet(app);
    await app.screenshot(out(`units-order-menu-${colorScheme}`));
    // the middle out: 3 steps, so the cascade ends sooner
    await app.press('id:timeline-units-from-title-center');
    await app.waitUntil(() => app.layout('id:timeline-units-bar-title')!.width < before - 20, { timeout: 8000 });
    // a shuffle keeps every step: the bar as long as from the first
    await app.press('id:timeline-units-order-title');
    await app.waitFor('id:timeline-units-from-title-random', { timeout: 5000 });
    await app.press('id:timeline-units-from-title-random');
    await app.waitUntil(() => Math.abs(app.layout('id:timeline-units-bar-title')!.width - before) < 2, { timeout: 8000 });
    // the menu opened again once the file is read back: random offers a reshuffle
    await app.wait(800);
    await app.press('id:timeline-units-order-title');
    await app.waitFor('id:timeline-units-reshuffle-title', { timeout: 5000 });
    await app.keyboard.press('escape');
    await app.wait(600);
    await quiet(app);
    await app.screenshot(out(`units-order-random-${colorScheme}`));
    // from the first again: the default, so staggerFrom is taken away
    await app.press('id:timeline-units-order-title');
    await app.waitFor('id:timeline-units-from-title-start', { timeout: 5000 });
    await app.press('id:timeline-units-from-title-start');
    await app.wait(800);
    await app.press('id:timeline-units-order-title');
    await app.waitFor('id:timeline-units-from-title-start', { timeout: 5000 });
    expect(app.layout('id:timeline-units-reshuffle-title')).toBeNull();
    await app.keyboard.press('escape');
  }, 120000);
