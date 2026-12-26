// The curve area under the play bar, in an element's tab (curve-area.tsx), on the web target: shut with 全部, opened on
// one value's chip; the handles of the curve into the keyframe at the playhead; a handle dragged writes that curve, and
// taken by its line far from its dot it moves as much as the pointer; a box drawn on empty space picks two keyframes; a
// preset applies to both; their curve saved to the project, and to my own presets, comes back as a preset of its own.
// Pictures land in out/studio-nsh/curve-*.png.
// Against a signed-out test home and a throwaway project served by `moga serve` (moga.server below names its address): nsh test --target web test/curve.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const SERVER = 'http://127.0.0.1:8790';
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the curve of one value, its handles and presets (${colorScheme})`, async () => {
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
        'moga.server': SERVER,
        'moga.tabs': JSON.stringify({ width: 320 }),
        'moga.params': JSON.stringify({ mode: 'attrs', snap: true, curves: false }),
      },
    });
    await app.waitFor('id:rail-chat', { timeout: 30000 });
    await app.wait(1500);
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:tsx-value-spinner-param:angle', { timeout: 15000 });
      await app.wait(1500);
      // with 全部 the button is there but takes no press, and nothing opens
      expect(app.shows('id:curve-toggle')).toBe(true);
      expect(app.shows('id:curve-plot')).toBe(false);
      await app.screenshot(out(`curve-collapsed-${colorScheme}`));

      // the angle's chip, then the button: the plot opens under the track, its time lined up with it
      await app.press('id:key-chip-spinner/param:angle');
      await app.wait(500);
      await app.press('id:curve-toggle');
      await app.waitFor('id:curve-plot', { timeout: 5000 });
      const track = app.layout('id:playbar')!;
      const p0 = app.layout('id:curve-point-0')!;
      const p2 = app.layout('id:curve-point-2')!;
      // keyframes at 0 s and 3 s of a 4 s element stand where the track puts those moments
      expect(Math.abs(p0.x - track.x) <= 2).toBe(true);
      expect(Math.abs(p2.x - (track.x + (track.width * 3) / (4 - 1 / 30))) <= 3).toBe(true);
      // at 0 s there is no curve into a keyframe: no handles
      expect(app.shows('id:curve-handle-1-1')).toBe(false);

      // the playhead on the angle's 1.5 s keyframe: the curve into it shows its two handles
      await app.drag('id:playbar-key-45', { x: 0, y: 0 });
      await app.wait(800);
      expect(app.shows('id:curve-handle-1-1')).toBe(true);
      expect(app.shows('id:curve-handle-1-2')).toBe(true);
      await app.screenshot(out(`curve-handles-${colorScheme}`));

      // its second handle dragged: the curve is written, and the handle stays where it was let go
      const h0 = app.layout('id:curve-handle-1-2')!;
      await app.drag('id:curve-handle-1-2', { x: 40, y: -30 });
      await app.wait(1500);
      const h1 = app.layout('id:curve-handle-1-2')!;
      expect(Math.abs(h1.x - (h0.x + 40)) <= 4).toBe(true);
      expect(Math.abs(h1.y - (h0.y - 30)) <= 4).toBe(true);
      await app.screenshot(out(`curve-dragged-${colorScheme}`));

      // the same handle taken by the middle of its line, far from its dot: it moves by as much as the pointer
      const l0 = app.layout('id:curve-handle-line-1-2')!;
      expect(Math.hypot(l0.x - h1.x, l0.y - h1.y) > 12).toBe(true);
      await app.drag('id:curve-handle-line-1-2', { x: 30, y: 20 });
      await app.wait(1500);
      const h2 = app.layout('id:curve-handle-1-2')!;
      expect(Math.abs(h2.x - (h1.x + 30)) <= 4).toBe(true);
      expect(Math.abs(h2.y - (h1.y + 20)) <= 4).toBe(true);
      await app.screenshot(out(`curve-line-dragged-${colorScheme}`));

      // 二次: one control point
      await app.press('id:curve-degree-quad');
      await app.wait(1500);
      expect(app.shows('id:curve-handle-1-q')).toBe(true);
      expect(app.shows('id:curve-handle-1-1')).toBe(false);
      await app.screenshot(out(`curve-quad-${colorScheme}`));

      // a box from the plot's empty corner over the 1.5 s and 3 s keyframes picks both: both curves show handles, two
      // each, since only the first is quadratic
      const corner = app.layout('id:curve-plot-corner')!;
      await app.drag('id:curve-plot-corner', { x: p2.x - corner.x + 12, y: 200 });
      await app.wait(600);
      await app.screenshot(out(`curve-marquee-${colorScheme}`));
      expect(app.shows('id:curve-handle-1-1')).toBe(true);
      expect(app.shows('id:curve-handle-2-2')).toBe(true);

      // a preset (M3's standard curve) on both: cubic again, two handles each
      await app.press('id:curve-presets');
      await app.waitFor('id:curve-presets-popup', { timeout: 3000 });
      await app.screenshot(out(`curve-presets-${colorScheme}`));
      await app.press('id:curve-preset-m3-1');
      await app.wait(1500);
      expect(app.shows('id:curve-handle-1-1')).toBe(true);
      expect(app.shows('id:curve-handle-2-2')).toBe(true);

      // their curve saved to the project: it comes back as a preset of the project's own
      await app.type('id:curve-save-name', `Soft ${colorScheme}`);
      await app.press('id:curve-save');
      await app.wait(300);
      await app.press('id:curve-save-project');
      await app.wait(1500);
      expect(app.shows('id:curve-preset-project-0')).toBe(true);
      await app.screenshot(out(`curve-saved-${colorScheme}`));

      // the same curve kept as one of my own: 我的预设 lists it first, on this computer only while signed out
      const personal = `Mine ${colorScheme} ${Date.now()}`;
      await app.type('id:curve-save-name', personal);
      await app.press('id:curve-save');
      await app.wait(300);
      await app.press('id:curve-save-mine');
      await app.waitFor(`label:${personal}`, { timeout: 5000 });
      expect(app.shows('id:curve-group-mine-note')).toBe(true);
      await app.screenshot(out(`curve-mine-${colorScheme}`));
      // a preset of my own applies as any other: the back-in-out curve, then mine again
      await app.press('id:curve-preset-back-2');
      await app.wait(1200);
      await app.press(`label:${personal}`);
      await app.wait(1200);
      expect(app.shows('id:curve-handle-1-1')).toBe(true);
      await app.rightClick(`label:${personal}`);
      await app.press('id:curve-delete-mine');
      await app.waitUntil(() => !app.shows(`label:${personal}`));
      expect(app.shows('id:curve-preset-project-0')).toBe(true);
      await app.keyboard.press('escape');
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 180000);
