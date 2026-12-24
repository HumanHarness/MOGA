// A clip dragged up on the web target, in a layer composition in TSX: the end card dragged two rows up takes the intro's
// row, drawn over it (move_elements with row), its time unchanged, written once when let go; one undo puts it back
// (docs/decisions/timeline.md#move). Pictures land in out/studio-nsh/timeline-move-row-*.png.
// Against a running `moga serve` on port 8790 with the demo seeded (node scripts/studio-seed.ts --timeline-layers),
// whose `timed` it opens: nsh test --target web test/timeline-move-row.test.tsx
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
    await app.type('id:palette-input', 'timed');
    await app.waitFor('id:palette-row-composition:timed', { timeout: 5000 });
    await app.press('id:palette-row-composition:timed');
    await app.waitFor('id:tab-tsx-compositions/timed.tsx', { timeout: 5000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-endcard', { timeout: 10000 });
    await app.wait(600);
    await app.screenshot(out(`timeline-move-row-before-${colorScheme}`));
    const y = (id: string) => app.layout(`id:timeline-head-row-${id}`)!.y;
    expect(y('intro')).toBeLessThan(y('team'));
    expect(y('team')).toBeLessThan(y('endcard'));
    const before = app.layout('id:timeline-clip-endcard')!;

    // two rows up, onto the intro's row: it takes that row, the intro and team one row down
    await app.drag('id:timeline-clip-endcard', { x: 0, y: -2 * LANE });
    await app.waitUntil(() => y('endcard') < y('intro'), { timeout: 5000 });
    expect(y('intro')).toBeLessThan(y('team'));
    const after = app.layout('id:timeline-clip-endcard')!;
    expect(Math.abs(after.x - before.x)).toBeLessThan(2);
    expect(Math.abs(after.width - before.width)).toBeLessThan(2);
    await app.wait(600);
    await app.screenshot(out(`timeline-move-row-after-${colorScheme}`));

    await app.keyboard.press('mod+z');
    await app.waitUntil(() => y('team') < y('endcard'), { timeout: 5000 });
    await app.wait(800);
  }, 120000);
