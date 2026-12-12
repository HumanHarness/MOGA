// The motion path on the frame (docs/decisions/timeline.md §7.20, TB36), on the web target: in `intro`, the glow picked
// in the element list shows the path its keyframed X makes, a dot per frame and a square per keyframe; its second
// square dragged on the frame moves that keyframe (transform_elements at its time, one write) and one undo puts it back.
// Pictures land in out/studio-nsh/motion-path-*.png. Against a running `moga serve` with the demo seeded (node
// scripts/studio-seed.ts): nsh test --target web test/motion-path.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a keyframe moved on the motion path (${colorScheme})`, async () => {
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
    await app.press('id:element-row-intro-glow');
    await app.waitFor('id:motion-key-1', { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`motion-path-before-${colorScheme}`));
    const before = app.layout('id:motion-key-1')!;

    await app.drag('id:motion-key-1', { x: -90, y: 70 });
    // it follows the pointer (in the window's points, which the Studio's zoom may scale) and stays there once written
    await app.waitUntil(() => app.layout('id:motion-key-1')!.y - before.y > 50, { timeout: 15000 });
    expect(app.layout('id:motion-key-1')!.x - before.x).toBeLessThan(-60);
    await app.wait(800);
    await app.screenshot(out(`motion-path-after-${colorScheme}`));

    await app.keyboard.press('mod+z');
    await app.waitUntil(() => Math.abs(app.layout('id:motion-key-1')!.y - before.y) < 2, { timeout: 8000 });
  }, 120000);
