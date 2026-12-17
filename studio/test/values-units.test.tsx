// A text's 逐字动画 group in its values under its row in a TSX composition's tab (docs/decisions/text-animators.md §3),
// on the web target: in `type`, the title's values opened list its own values, then the animator's header (split,
// stagger, mask, +) with its unit values named in words a step in, and no rows of their own for split, stagger and
// unitMask. The stagger typed in the header is written. Pictures land in out/studio-nsh/values-units-*.png. Against a
// running `moga serve` with the seeded demo and its text animators (node scripts/studio-seed.ts --units):
// nsh test --target web test/values-units.test.tsx (it undoes what it wrote).
import { expect, open, test, type App } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

/** The preview cannot draw on a machine without a GPU; its notice would cover the tab. */
async function quiet(app: App) {
  if (app.layout('id:error-notice-close')) await app.press('id:error-notice-close');
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`a text's values show its 逐字动画 group (${colorScheme})`, async () => {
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
        'moga.tabs': JSON.stringify({ width: 420 }),
      },
    });
    // the values need no drawn stage
    await app.waitFor('id:rail-timeline', { timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'type');
    await app.waitFor('id:palette-row-composition:type', { timeout: 5000 });
    await app.press('id:palette-row-composition:type');
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.waitFor('id:tsx-layer-title', { timeout: 15000 });
    await quiet(app);

    // all its values: its own, then the header, then its unit values in words, a step in
    await app.press('id:tsx-layer-title-properties');
    await app.waitFor('id:tsx-units-head-title', { timeout: 5000 });
    const own = app.layout('id:tsx-value-title-text')!;
    const head = app.layout('id:tsx-units-head-title')!;
    const rise = app.layout('id:tsx-value-title-unitY')!;
    const fade = app.layout('id:tsx-value-title-unitOpacity')!;
    expect(own.y < head.y && head.y < rise.y && rise.y < fade.y).toBe(true);
    expect(rise.x).toBeGreaterThan(own.x);
    expect(app.texts().includes('上下位移')).toBe(true);
    // split, stagger and the mask are the header's, not rows of their own
    expect(app.count('id:tsx-units-split-title')).toBe(1);
    expect(app.count('id:tsx-value-title-split')).toBe(0);
    expect(app.count('id:tsx-value-title-stagger')).toBe(0);
    await app.wait(600);
    await quiet(app);
    await app.screenshot(out(`values-units-${colorScheme}`));

    // the stagger typed in the header is written; the timeline shows the same
    await app.press('id:tsx-units-stagger-title');
    await app.waitFor('id:tsx-units-stagger-title-input', { timeout: 3000 });
    for (let i = 0; i < 6; i++) await app.keyboard.press('backspace');
    await app.type('id:tsx-units-stagger-title-input', '0.1');
    await app.submit('id:tsx-units-stagger-title-input');
    await app.waitUntil(() => app.texts().includes('0.10'), { timeout: 8000 });
    await app.press('id:rail-timeline');
    await app.press('id:timeline-open-title');
    await app.waitUntil(() => app.texts().includes('8 × 0.10s'), { timeout: 8000 });
    await app.wait(600);
    await quiet(app);
    await app.screenshot(out(`values-units-typed-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => app.texts().includes('8 × 0.06s'), { timeout: 8000 });
  }, 120000);
