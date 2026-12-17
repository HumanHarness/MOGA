// A text's 逐字动画 group on the timeline (docs/decisions/text-animators.md §2), on the web target: in `type`, the
// title's row opened shows its animator's header (split, stagger, mask, +) over its unit values named in words, and the
// cascade bar to where its last character lands; the bar's end dragged right sets a longer stagger. The kicker, with no
// animator, gets one from + (上下位移 at the playhead, with split and stagger). Pictures land in
// out/studio-nsh/timeline-units-*.png. Against a running `moga serve` with the seeded demo and its text animators
// (node scripts/studio-seed.ts --units): nsh test --target web test/timeline-units.test.tsx (it undoes what it wrote).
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
  test(`a text opens to its 逐字动画 group (${colorScheme})`, async () => {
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
    // the unit values sit under the header, named in words, in the catalogue's order
    const head = app.layout('id:timeline-units-head-title')!;
    const rise = app.layout('id:timeline-key-head-title-unitY')!;
    const fade = app.layout('id:timeline-key-head-title-unitOpacity')!;
    expect(rise.y > head.y && fade.y > rise.y).toBe(true);
    expect(app.texts().includes('上下位移')).toBe(true);
    // 8 characters 0.06 s apart: the bar runs from 0.3 s to 0.8 + 7 × 0.06 = 1.22 s
    const bar = app.layout('id:timeline-units-bar-title')!;
    expect(bar.width > 0).toBe(true);
    expect(app.texts().some((t) => t.includes('8 × 0.06s'))).toBe(true);
    await app.wait(800);
    await quiet(app);
    await app.screenshot(out(`timeline-units-${colorScheme}`));
    // the bar's end dragged right: a longer stagger, written once let go
    await app.drag('id:timeline-units-end-title', {
      x: Math.max(40, bar.width * 0.6),
    });
    await app.waitUntil(() => app.texts().some((t) => /^8 × 0\.(0[7-9]|[1-9]\d)s$/.test(t)), { timeout: 8000 });
    await app.wait(600);
    await quiet(app);
    await app.screenshot(out(`timeline-units-dragged-${colorScheme}`));
    // the kicker gets an animator from +
    await app.press('id:timeline-open-title');
    await app.press('id:timeline-open-kicker');
    await app.waitFor('id:timeline-units-head-kicker', { timeout: 10000 });
    expect(app.layout('id:timeline-units-split-kicker')).toBeNull();
    await bringUp(app, 'timeline-units-head-kicker');
    await app.press('id:timeline-units-add-kicker');
    await app.waitFor('id:timeline-units-add-kicker-unitY', { timeout: 5000 });
    await app.press('id:timeline-units-add-kicker-unitY');
    await app.waitFor('id:timeline-key-kicker-unitY-1', { timeout: 10000 });
    expect(app.layout('id:timeline-units-split-kicker')).not.toBeNull();
    await bringUp(app, 'timeline-key-head-kicker-y');
    await app.wait(800);
    await quiet(app);
    await app.screenshot(out(`timeline-units-added-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.wait(600);
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => app.layout('id:timeline-key-kicker-unitY-1') === null, { timeout: 8000 });
  }, 120000);
