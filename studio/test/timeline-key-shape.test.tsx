// Keyframes drawn by how the value moves through them (core/key-shape.ts), on the web target: in `intro`, the glow's X
// keyframes are linear (diamonds); two keyframes put on its Scale at the playhead ease (rounded diamonds), the first
// showing the curve out of it. Pictures land in out/studio-nsh/timeline-key-shape-*.png. Against a running `moga serve`
// with the seeded demo (node scripts/studio-seed.ts): nsh test --target web test/timeline-key-shape.test.tsx (it undoes
// what it wrote).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`keyframes shaped by their ease (${colorScheme})`, async () => {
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
    await app.waitFor('id:timeline-open-intro-glow', { timeout: 10000 });
    await app.press('id:timeline-open-intro-glow');
    await app.waitFor('id:timeline-key-intro-glow-x-0', { timeout: 10000 });
    // two keyframes on Scale, at the playhead and a little later
    const ruler = app.layout('id:timeline-ruler')!;
    await app.drag('id:timeline-ruler', { x: -ruler.width * 0.3 });
    await app.press('id:timeline-key-toggle-intro-glow-scale');
    await app.waitFor('id:timeline-key-intro-glow-scale-0', { timeout: 10000 });
    await app.drag('id:timeline-ruler', { x: 120 });
    await app.press('id:timeline-key-toggle-intro-glow-scale');
    await app.waitFor('id:timeline-key-intro-glow-scale-1', { timeout: 10000 });
    expect(app.layout('id:timeline-key-intro-glow-x-1')).not.toBeNull();
    await app.wait(800);
    await app.screenshot(out(`timeline-key-shape-${colorScheme}`));
    // the glow's values unfolded: the keyframe row over the play bar draws its keyframes in the same shapes
    await app.press('id:element-adjust-intro-glow');
    await app.wait(1200);
    await app.screenshot(out(`timeline-key-shape-playbar-${colorScheme}`));
    await app.press('id:element-adjust-intro-glow');
    await app.wait(600);
    await app.keyboard.press('mod+z');
    await app.wait(600);
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => app.layout('id:timeline-key-intro-glow-scale-0') === null, { timeout: 8000 });
  }, 120000);
