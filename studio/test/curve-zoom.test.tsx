// The curve area made bigger and zoomed (curve-tools.tsx, curve-zoom.ts), on the web target: its grip (at its top) dragged up
// makes the plot taller; zoomed in on time (Shift+F12 in params-entry.tsx, as the wheel would), a handle dragged still
// moves with the pointer point for point, so the same travel changes the curve less; the hand (its button, or Space
// over the area) drags the plot along; 显示全部 shows everything again; a keyframe's value tuned in its popover moves
// the curve at once, before it is written. Pictures land in out/studio-nsh/curve-zoom-*.png.
// Against a running `moga serve` (moga.server below names its address): nsh test --target web test/curve-zoom.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const SERVER = 'http://127.0.0.1:8790';
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the curve area taller, zoomed in and moved by hand (${colorScheme})`, async () => {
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
      await app.press('id:key-chip-spinner/param:angle');
      await app.wait(500);
      await app.press('id:curve-toggle');
      await app.waitFor('id:curve-plot', { timeout: 5000 });
      // the playhead on the angle's 1.5 s keyframe: the curve into it shows its handles
      await app.drag('id:playbar-key-45', { x: 0, y: 0 });
      await app.wait(800);
      expect(app.enabled('id:curve-fit')).toBe(false);
      await app.screenshot(out(`curve-zoom-before-${colorScheme}`));

      // the grip at the area's top dragged up: the plot is taller by as much
      const h0 = app.layout('id:curve-plot')!.height;
      await app.drag('id:curve-grip', { x: 0, y: -120 });
      await app.wait(500);
      const h1 = app.layout('id:curve-plot')!.height;
      expect(Math.abs(h1 - (h0 + 120)) <= 4).toBe(true);

      // zoomed in on time (its first half): the handles spread out, and 显示全部 can be pressed
      const a0 = app.layout('id:curve-handle-1-1')!;
      await app.keyboard.press('shift+f12');
      await app.wait(800);
      expect(app.enabled('id:curve-fit')).toBe(true);
      await app.screenshot(out(`curve-zoom-in-${colorScheme}`));

      // a handle dragged while zoomed in moves with the pointer, point for point
      const z0 = app.layout('id:curve-handle-1-1')!;
      expect(z0.x !== a0.x).toBe(true);
      await app.drag('id:curve-handle-1-1', { x: 40, y: -30 });
      await app.wait(1500);
      const z1 = app.layout('id:curve-handle-1-1')!;
      expect(Math.abs(z1.x - (z0.x + 40)) <= 4).toBe(true);
      expect(Math.abs(z1.y - (z0.y - 30)) <= 4).toBe(true);

      // Space over the area takes the hand; a drag on the plot then moves it, handles and all, and picks nothing
      await app.hover('id:curve-plot');
      await app.keyboard.press('space');
      await app.wait(200);
      expect(app.accessibility('id:curve-hand')!.selected || app.accessibility('id:curve-hand')!.pressed === 'true').toBe(true);
      await app.drag('id:curve-plot', { x: -60, y: 40 });
      await app.wait(600);
      const m = app.layout('id:curve-handle-1-1')!;
      expect(Math.abs(m.x - (z1.x - 60)) <= 4).toBe(true);
      expect(Math.abs(m.y - (z1.y + 40)) <= 4).toBe(true);
      await app.screenshot(out(`curve-zoom-moved-${colorScheme}`));
      await app.press('id:curve-hand');

      // 显示全部: the whole stretch and the value's own scale again
      await app.press('id:curve-fit');
      await app.wait(600);
      expect(app.enabled('id:curve-fit')).toBe(false);
      expect(app.shows('id:playbar-zoom')).toBe(false);

      // a keyframe's value tuned in its popover, before it is written: the curve moves with the stage at once
      const p0 = app.layout('id:curve-point-1')!;
      await app.drag('id:playbar-key-45', { x: 0, y: 0 });
      await app.waitFor('id:key-value', { timeout: 5000 });
      await app.press('id:key-value-spinner/param:angle-field');
      await app.waitFor('id:key-value-spinner/param:angle-field-input', { timeout: 3000 });
      for (let i = 0; i < 4; i++) await app.keyboard.press('backspace');
      await app.type('id:key-value-spinner/param:angle-field-input', '200');
      await app.submit('id:key-value-spinner/param:angle-field-input');
      await app.wait(400);
      const p1 = app.layout('id:curve-point-1')!;
      expect(p1.y < p0.y - 10).toBe(true);
      await app.screenshot(out(`curve-zoom-tuned-${colorScheme}`));
      // put back: the curve too
      await app.press('id:key-value-reset');
      await app.wait(400);
      expect(Math.abs(app.layout('id:curve-point-1')!.y - p0.y) <= 2).toBe(true);
      await app.keyboard.press('escape');
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 180000);
