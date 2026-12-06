// An element's own tab, on the web target: under the tabs, the values its code declares, each with its control (a
// range and a field, a colour, a switch, a choice), and its keyframes A, B, C as chips and as diamonds on the play bar.
// A press on a keyframe takes the playhead there and the rows show its values; a value set there sets that keyframe.
// Pictures land in out/studio-nsh/params-*.png.
// Against a running `moga serve` on its default port: nsh test --target web test/params.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`an element's values and keyframes (${colorScheme})`, async () => {
    const app = await open('./params-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ width: 320 }) },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:param-list', { timeout: 15000 });
      await app.waitFor('id:param-row-angle', { timeout: 10000 });
      await app.wait(2000);
      for (const n of ['angle', 'size', 'tint', 'glow', 'shape']) expect(app.shows(`id:param-row-${n}`)).toBe(true);
      // three keyframes: chips over the rows and diamonds on the play bar
      for (const k of ['A', 'B', 'C']) {
        expect(app.shows(`id:param-key-${k}`)).toBe(true);
        expect(app.shows(`id:playbar-key-${k}`)).toBe(true);
      }
      await app.screenshot(out(`params-${colorScheme}`));

      // keyframe B: the playhead goes there, and the angle shows its value at B
      await app.press('id:param-key-B');
      await app.wait(1500);
      // the angle's field shows its value at B (the frame's text list has it; A's was 0)
      expect(app.texts()).toContain('90');
      await app.screenshot(out(`params-key-b-${colorScheme}`));

      // the size set at B sets B's keyframe
      await app.press('id:param-size-field');
      await app.waitFor('id:param-size-field-input', { timeout: 3000 });
      await app.clear('id:param-size-field-input');
      await app.type('id:param-size-field-input', '520');
      await app.submit('id:param-size-field-input');
      await app.wait(2000);
      await app.screenshot(out(`params-set-b-${colorScheme}`));

      // the colour picker, with the design system's colours
      await app.press('id:param-tint-color');
      await app.wait(800);
      await app.screenshot(out(`params-color-${colorScheme}`));
      await app.keyboard.press('escape');
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 120000);
