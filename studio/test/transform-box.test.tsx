// The transform box on the frame (docs/decisions/timeline.md §7.19), on the web target: the headline picked in the element list
// shows its box, handles and anchor over the frame; dragged on the frame it moves there, drawn as it goes, written once
// when let go (transform_elements); one undo puts it back. Pictures land in out/studio-nsh/transform-box-*.png.
// Against a running `moga serve` on its default port with the demo seeded (node scripts/studio-seed.ts), whose `intro`
// it opens: nsh test --target web test/transform-box.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`an element moved on the frame with its transform box (${colorScheme})`, async () => {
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
    await app.waitFor('id:timeline-clip-headline', { timeout: 10000 });
    await app.press('id:element-row-headline');
    await app.waitFor('id:picked-box-headline', { timeout: 10000 });
    await app.waitFor('id:transform-box', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`transform-box-before-${colorScheme}`));
    const before = app.layout('id:picked-box-headline')!;

    // dragged on the frame from its middle: it moves with the pointer, its time unchanged
    await app.drag('id:picked-box-headline', { x: 120, y: 60 });
    await app.waitUntil(() => Math.abs(app.layout('id:picked-box-headline')!.x - before.x - 120) < 10, { timeout: 15000 });
    const after = app.layout('id:picked-box-headline')!;
    expect(Math.abs(after.y - before.y - 60)).toBeLessThan(10);
    expect(Math.abs(after.width - before.width)).toBeLessThan(2);
    await app.wait(800);
    await app.screenshot(out(`transform-box-after-${colorScheme}`));

    await app.keyboard.press('mod+z');
    await app.waitUntil(() => Math.abs(app.layout('id:picked-box-headline')!.x - before.x) < 2, { timeout: 8000 });
    await app.wait(800);
  }, 120000);
