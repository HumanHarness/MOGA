// Editing one value's keyframes on the play bar's keyframe row, on the web target: with the angle's chip pressed, a
// press on a keyframe picks it out and takes the playhead there, a second press opens its value, set in its field; a
// keyframe held and dragged moves on whole frames and never past its neighbour; where the playhead stands on no
// keyframe, the hollow diamond adds one there with its value open; the delete key takes the one picked out away.
// Pictures land in out/studio-nsh/key-edit-*.png.
// Against a running `moga serve` on its default port: nsh test --target web test/key-edit.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
// a keyframe of the picked value listens to the pointer itself (a press, or held and dragged): pressed in place

for (const colorScheme of ['light', 'dark'] as const)
  test(`a value's keyframes edited on the play bar (${colorScheme})`, async () => {
    const app = await open('./params-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.tabs': JSON.stringify({ width: 320 }),
        'moga.params': JSON.stringify({ mode: 'attrs', snap: true }),
      },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:param-filter-angle', { timeout: 15000 });
      await app.wait(1500);
      await app.press('id:param-filter-angle');
      await app.wait(600);

      // a press picks B (1.5 s) out and takes the playhead there; a second opens its value
      await app.drag('id:playbar-key-45', { x: 0, y: 0 });
      await app.waitFor('id:playbar-key-45-focus', { timeout: 5000 });
      expect(app.shows('id:key-value')).toBe(false);
      await app.drag('id:playbar-key-45', { x: 0, y: 0 });
      await app.waitFor('id:key-value', { timeout: 5000 });
      expect(app.shows('id:key-value-fresh')).toBe(false);
      await app.screenshot(out(`key-edit-value-${colorScheme}`));
      // its value typed in: 90 becomes 120
      await app.press('id:key-value-angle-field');
      await app.waitFor('id:key-value-angle-field-input', { timeout: 3000 });
      for (let i = 0; i < 4; i++) await app.keyboard.press('backspace');
      await app.type('id:key-value-angle-field-input', '120');
      await app.submit('id:key-value-angle-field-input');
      await app.wait(1500);
      expect(app.texts()).toContain('120');
      await app.screenshot(out(`key-edit-set-${colorScheme}`));
      await app.keyboard.press('escape');
      await app.wait(400);
      expect(app.shows('id:key-value')).toBe(false);

      // held and dragged far to the left: it stops a frame after A, never on or past it
      await app.drag('id:playbar-key-45', { x: -3000, y: 0 });
      await app.waitFor('id:playbar-key-1', { timeout: 8000 });
      await app.wait(800);
      expect(app.shows('id:playbar-key-45')).toBe(false);
      expect(app.shows('id:playbar-key-0')).toBe(true);
      expect(app.shows('id:playbar-key-1')).toBe(true);
      expect(app.shows('id:playbar-key-90')).toBe(true);
      // a drag never opens the value
      expect(app.shows('id:key-value')).toBe(false);
      await app.screenshot(out(`key-edit-drag-${colorScheme}`));

      // a second on, between keyframes: the hollow diamond at the playhead adds one there, its value open
      await app.keyboard.press('shift+right');
      await app.wait(800);
      await app.waitFor('id:playbar-key-ghost', { timeout: 5000 });
      await app.screenshot(out(`key-edit-ghost-${colorScheme}`));
      await app.press('id:playbar-key-ghost');
      await app.waitFor('id:key-value-fresh', { timeout: 8000 });
      await app.wait(800);
      expect(app.shows('id:playbar-key-31')).toBe(true);
      expect(app.shows('id:playbar-key-ghost')).toBe(false);
      await app.screenshot(out(`key-edit-added-${colorScheme}`));
      await app.keyboard.press('escape');
      await app.wait(400);

      // the delete key takes the keyframe picked out away
      await app.keyboard.press('backspace');
      await app.waitFor('id:playbar-key-ghost', { timeout: 8000 });
      expect(app.shows('id:playbar-key-31')).toBe(false);
      expect(app.shows('id:playbar-key-ghost')).toBe(true);
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 120000);
