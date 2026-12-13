// A library item dropped on the timeline on the web target (docs/decisions/timeline.md §7.3): the action composition
// carried from the library and let go over track 3 of the seed's cut at about 0.3 s goes in there (add_elements), its
// own length (2.7 s, ending before the teaser at 3.5 s), and is picked; one undo takes it back. Pictures land in out/studio-nsh/timeline-drop-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `cut` it opens: nsh test --target web test/timeline-drop.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`drop a composition from the library on the timeline (${colorScheme})`, async () => {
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
    await app.type('id:palette-input', 'cut');
    await app.waitFor('id:palette-row-composition:cut', { timeout: 5000 });
    await app.press('id:palette-row-composition:cut');
    await app.waitFor('id:tab-composition-cut', { timeout: 5000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-title', { timeout: 10000 });
    await app.press('id:rail-library');
    await app.wait(1500);
    const item = 'id:card-composition-action';
    await app.waitFor(item, { timeout: 10000 });
    await app.screenshot(out(`timeline-drop-before-${colorScheme}`));
    const from = app.layout(item)!;
    const lanes = app.layout('id:timeline-lanes')!;
    const v3 = app.layout('id:timeline-row-v3')!;
    const perSecond = lanes.width / 6;
    // over track 3, about 0.3 s in
    const to = { x: lanes.x + 0.3 * perSecond, y: v3.y + v3.height / 2 };
    await app.drag(item, { x: to.x - (from.x + from.width / 2), y: to.y - (from.y + from.height / 2) });
    await app.waitFor('id:timeline-clip-action', { timeout: 15000 });
    const clip = app.layout('id:timeline-clip-action')!;
    expect(Math.abs(clip.y - v3.y)).toBeLessThan(3);
    expect(Math.abs(clip.x - to.x)).toBeLessThan(perSecond / 10);
    expect(Math.abs(clip.width - 2.7 * perSecond)).toBeLessThan(perSecond / 10);
    await app.keyboard.press('escape');
    await app.wait(800);
    await app.screenshot(out(`timeline-drop-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:timeline-clip-action'), { timeout: 5000 });
    await app.wait(800);
  }, 120000);
