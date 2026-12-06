// An element's own tab, on the web target: under the tabs, the values its code declares in two ways, 属性 (each value,
// a keyed one unfolding to its keyframes and their curves) and 关键帧 (the keyframes A, B, C, each with how many values
// it sets); chips for all and each keyed value, and the keyframes on a row of their own over the play bar's track, one
// diamond per moment: the picked value's alone, or with none picked the value nearest the playhead's in its colour and
// the moments only others have muted. A press on a keyframe takes the playhead there and the rows show its values.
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
      await app.waitFor('id:param-list', { timeout: 15000 });
      await app.waitFor('id:param-row-angle', { timeout: 10000 });
      await app.wait(2000);
      for (const n of ['angle', 'size', 'fade', 'tint', 'glow', 'shape']) expect(app.shows(`id:param-row-${n}`)).toBe(true);
      // a chip for all and one per value with keyframes
      for (const n of ['all', 'angle', 'size', 'fade']) expect(app.shows(`id:param-filter-${n}`)).toBe(true);
      // the keyframe row over the track, 全部: at 0 s every value has a keyframe, so it follows the first listed, the
      // angle; one diamond per moment (frames 0, 45, 75, 90), the angle's in its colour, the size's 2.5 s muted
      for (const f of [0, 45, 90]) expect(app.shows(`id:playbar-key-${f}-angle`)).toBe(true);
      expect(app.shows('id:playbar-key-0-here')).toBe(true);
      expect(app.shows('id:playbar-key-75')).toBe(true);
      expect(app.shows('id:playbar-key-75-size')).toBe(false);
      expect(app.shows('id:playbar-key-0-size')).toBe(false);
      expect(app.shows('id:playbar-key-0-fade')).toBe(false);
      expect(app.shows('id:param-follows-angle')).toBe(true);
      expect(app.texts()).toContain('跟随');
      expect(app.shows('id:snap-toggle')).toBe(true);
      // the row sits directly over the track, as wide as it
      const keys = app.layout('id:playbar-keys')!;
      const track = app.layout('id:playbar')!;
      expect(keys.y + keys.height <= track.y + 1).toBe(true);
      expect(Math.abs(keys.width - track.width) <= 2).toBe(true);
      await app.screenshot(out(`params-${colorScheme}`));

      // a press on the muted diamond takes the playhead to 2.5 s: the row now follows the size, and the angle's 1.5 s
      // is the muted one
      await app.press('id:playbar-key-75');
      await app.wait(1200);
      expect(app.shows('id:playbar-key-75-size')).toBe(true);
      expect(app.shows('id:playbar-key-75-here')).toBe(true);
      expect(app.shows('id:playbar-key-0-size')).toBe(true);
      expect(app.shows('id:playbar-key-45')).toBe(true);
      expect(app.shows('id:playbar-key-45-angle')).toBe(false);
      expect(app.shows('id:param-follows-size')).toBe(true);
      await app.screenshot(out(`params-follow-${colorScheme}`));
      // the next keyframe of any value: the angle's 3 s, which the row then follows
      await app.press('id:key-next');
      await app.wait(1200);
      expect(app.shows('id:playbar-key-90-here')).toBe(true);
      expect(app.shows('id:param-follows-angle')).toBe(true);

      // the angle's chip: the row shows its keyframes alone, in its colour, nothing muted
      await app.press('id:param-filter-angle');
      await app.wait(600);
      for (const f of [0, 45, 90]) expect(app.shows(`id:playbar-key-${f}-angle`)).toBe(true);
      expect(app.shows('id:playbar-key-75')).toBe(false);
      expect(app.texts()).toContain('只看');
      // the keyframe before, of the angle alone: 1.5 s
      await app.press('id:key-prev');
      await app.wait(1200);
      expect(app.shows('id:playbar-key-45-here')).toBe(true);
      await app.screenshot(out(`params-picked-${colorScheme}`));
      // its keyframes unfolded on its row: B's a press away, with the curve into it
      await app.press('id:param-stops-toggle-angle');
      await app.wait(400);
      await app.press('id:param-stop-angle-45');
      await app.wait(1500);
      expect(app.texts()).toContain('90');
      expect(app.shows('id:param-ease-angle-45')).toBe(true);
      await app.screenshot(out(`params-attr-${colorScheme}`));
      await app.press('id:param-filter-all');

      // 关键帧: A, B, C with how many values each sets; at B, its values, the rest folded
      await app.press('id:param-mode-keys');
      await app.wait(800);
      for (const k of ['A', 'B', 'C']) expect(app.shows(`id:param-key-${k}`)).toBe(true);
      expect(app.shows('id:param-row-fade')).toBe(true);
      expect(app.shows('id:param-row-size')).toBe(false);
      await app.press('id:param-key-more');
      await app.wait(400);
      expect(app.shows('id:param-row-size')).toBe(true);
      await app.screenshot(out(`params-keys-${colorScheme}`));

      // the keyframe after B (1.5 s) is C, the size's 2.5 s, then D, the angle's 225° at 3 s
      await app.press('id:key-next');
      await app.wait(800);
      await app.press('id:key-next');
      await app.wait(1200);
      expect(app.texts()).toContain('225');

      // the colour picker, with the design system's colours
      await app.press('id:param-mode-attrs');
      await app.wait(400);
      await app.press('id:param-tint-color');
      await app.wait(800);
      await app.screenshot(out(`params-color-${colorScheme}`));
      await app.keyboard.press('escape');
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 120000);
