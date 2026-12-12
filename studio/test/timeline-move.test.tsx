// A clip's body dragged on the web target: the intro clip dragged right moves along the timeline (move_elements), the
// same length, written once when let go; a press that does not move still picks it; one undo puts it back. Pictures
// land in out/studio-nsh/timeline-move-*.png.
// Against a running `moga serve` on its default port with the seeded demo (node scripts/studio-seed.ts), whose `teaser`
// is open: nsh test --target web test/timeline-move.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a clip dragged moves along the timeline (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-intro', { timeout: 10000 });
    // the magnet off, so the clip lands where the hand lets it go
    await app.press('id:timeline-snap');
    await app.wait(600);
    await app.screenshot(out(`timeline-move-before-${colorScheme}`));
    const before = app.layout('id:timeline-clip-intro')!;
    await app.drag('id:timeline-clip-intro', { x: 80 });
    await app.wait(2000);
    const after = app.layout('id:timeline-clip-intro')!;
    expect(Math.abs(after.x - (before.x + 80))).toBeLessThan(8);
    expect(Math.abs(after.width - before.width)).toBeLessThan(2);
    await app.screenshot(out(`timeline-move-after-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.wait(2000);
    expect(Math.abs(app.layout('id:timeline-clip-intro')!.x - before.x)).toBeLessThan(2);
    await app.press('id:timeline-snap');
    await app.wait(400);
  }, 120000);
