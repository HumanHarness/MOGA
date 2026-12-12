// The timeline's shades (docs/decisions/timeline.md#clips): in `teaser`, `team`'s head trimmed shows the part of the
// nested composition it no longer plays, palest, before its bar; `team` picked turns solid in its label's own colour
// and its row header's name takes its container; `action` under the pointer takes its container. Pictures land in
// out/studio-nsh/timeline-shades-*.png. Against a running `moga serve` with the seeded demo (node
// scripts/studio-seed.ts), `teaser` open: nsh test --target web test/timeline-shades.test.tsx (it undoes its trim).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`clips and row headers in their shades (${colorScheme})`, async () => {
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
    await app.waitFor('id:timeline-clip-team', { timeout: 10000 });
    expect(app.layout('id:timeline-source-team')).not.toBeNull();
    const before = app.layout('id:timeline-clip-team')!;
    await app.drag('id:timeline-head-team', { x: before.width / 3 });
    await app.waitUntil(() => app.layout('id:timeline-clip-team')!.x > before.x + 4, { timeout: 8000 });
    const source = app.layout('id:timeline-source-team')!;
    expect(source.x).toBeLessThan(app.layout('id:timeline-clip-team')!.x - 4);
    await app.hover('id:timeline-clip-action');
    await app.wait(800);
    await app.screenshot(out(`timeline-shades-${colorScheme}`));
    // picked (the pick's bar opens over the timeline's left)
    await app.drag('id:timeline-clip-team', { x: 0, y: 0 });
    await app.wait(800);
    await app.screenshot(out(`timeline-shades-picked-${colorScheme}`));
    await app.press('id:toolbar-close');
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => Math.abs(app.layout('id:timeline-clip-team')!.x - before.x) < 2, { timeout: 8000 });
  }, 120000);
