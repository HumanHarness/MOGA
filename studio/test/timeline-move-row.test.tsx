// A clip dragged up on the web target, in a layer composition: the kicker dragged two rows up takes the subtitle's row,
// drawn over it (move_elements with row), its time unchanged, written once when let go; one undo puts it back
// (docs/decisions/timeline.md#move). Pictures land in out/studio-nsh/timeline-move-row-*.png.
// Against a running `moga serve` on its default port with the demo seeded (node scripts/studio-seed.ts), whose `intro`
// it opens: nsh test --target web test/timeline-move-row.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
/** A lane's height (timeline-panel.tsx). */
const LANE = 32;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a layer dragged into another row (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'intro');
    await app.waitFor('id:palette-row-composition:intro', { timeout: 5000 });
    await app.press('id:palette-row-composition:intro');
    await app.waitFor('id:tab-composition-intro', { timeout: 5000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-kicker', { timeout: 10000 });
    await app.wait(600);
    await app.screenshot(out(`timeline-move-row-before-${colorScheme}`));
    const y = (id: string) => app.layout(`id:timeline-head-row-${id}`)!.y;
    expect(y('sub')).toBeLessThan(y('headline'));
    expect(y('headline')).toBeLessThan(y('kicker'));
    const before = app.layout('id:timeline-clip-kicker')!;

    // two rows up, onto the subtitle's row: it takes that row, the subtitle and headline one row down
    await app.drag('id:timeline-clip-kicker', { x: 0, y: -2 * LANE });
    await app.waitUntil(() => y('kicker') < y('sub'), { timeout: 5000 });
    expect(y('sub')).toBeLessThan(y('headline'));
    const after = app.layout('id:timeline-clip-kicker')!;
    expect(Math.abs(after.x - before.x)).toBeLessThan(2);
    expect(Math.abs(after.width - before.width)).toBeLessThan(2);
    await app.wait(600);
    await app.screenshot(out(`timeline-move-row-after-${colorScheme}`));

    await app.keyboard.press('mod+z');
    await app.waitUntil(() => y('headline') < y('kicker'), { timeout: 5000 });
    await app.wait(800);
  }, 120000);
