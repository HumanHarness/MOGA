// The timeline panel on the web target: opened from the rail, it shows the open composition's rows (its layers here,
// top first) with their clips; a clip's end dragged left trims it, written once when let go, and the clip stays as
// short once the rows are read again. Pictures land in out/studio-nsh/timeline-panel-*.png.
// Against a running `moga serve` on its default port with the seeded demo (node scripts/studio-seed.ts), whose `teaser`
// is open (each test undoes its trim): nsh test --target web test/timeline-panel.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`trim a clip's end on the timeline panel (${colorScheme})`, async () => {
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
    await app.wait(600);
    await app.screenshot(out(`timeline-panel-${colorScheme}`));

    const before = app.layout('id:timeline-clip-intro')!;
    await app.drag('id:timeline-tail-intro', { x: -before.width / 2 });
    await app.wait(2000);
    const after = app.layout('id:timeline-clip-intro')!;
    // about half as long, from where it started
    expect(Math.abs(after.x - before.x)).toBeLessThan(2);
    expect(Math.abs(after.width - before.width / 2)).toBeLessThan(12);
    await app.screenshot(out(`timeline-panel-trimmed-${colorScheme}`));

    // a step of the history like any edit: undone, the clip is as long as it was
    await app.keyboard.press('mod+z');
    await app.wait(2000);
    expect(Math.abs(app.layout('id:timeline-clip-intro')!.width - before.width)).toBeLessThan(2);
  }, 120000);
