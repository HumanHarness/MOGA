// Keyframes too dense to draw one by one (a camera path baked to a keyframe every frame), on the web target: a minute
// of an angle keyframed every second frame and a size on the frames between, 1799 moments over the play bar. The
// keyframe row draws them as a band (no view per keyframe: its views stay a handful, its count is in its value), a
// press on it takes the playhead to the nearest moment, never its neighbour; the curve area draws the angle's curve
// without a point per keyframe. Pictures land in out/studio-nsh/dense-keys-*.png.
// Against a running `moga serve` (moga.server below names its address): nsh test --target web test/dense-keys.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const SERVER = 'http://127.0.0.1:8790';
const out = (name: string) => `../out/studio-nsh/${name}.png`;
/** The views inside a node of the accessibility tree, all the way down. */
const count = (n: { children?: unknown[] } | null): number => (n?.children ?? []).reduce<number>((a, c) => a + 1 + count(c as { children?: unknown[] }), 0);

for (const colorScheme of ['light', 'dark'] as const)
  test(`a dense run of keyframes on the row and in the curve area (${colorScheme})`, async () => {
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
        'moga.params': JSON.stringify({ snap: false, curves: false }),
      },
    });
    await app.waitFor('id:rail-chat', { timeout: 30000 });
    await app.wait(1500);
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f9');
    try {
      await app.waitFor('id:playbar-keys', { timeout: 20000 });
      await app.wait(2000);
      // the row says how many moments it holds; it has no view per moment, only the one at the playhead
      const row = app.accessibility('id:playbar-keys')!;
      expect(row.value).toBe('关键帧：1799');
      expect(count(row) < 10).toBe(true);
      expect(app.shows('id:playbar-key-0-here')).toBe(true);
      expect(app.shows('id:playbar-key-2')).toBe(false);
      await app.screenshot(out(`dense-keys-row-${colorScheme}`));

      // a press at 40% of the row takes the playhead to the moment nearest it: the frame under the pointer
      const keys = app.layout('id:playbar-keys')!;
      const end = 60 - 1 / 30;
      for (const u of [0.4, 0.7313]) {
        await app.press('id:playbar-keys', { position: { x: keys.width * u, y: keys.height / 2 } });
        await app.wait(800);
        const frame = Math.round(u * end * 30);
        expect(app.shows(`id:playbar-key-${frame}-here`)).toBe(true);
      }

      // the angle's curve: drawn from its keyframes read once per pixel, no point per keyframe
      await app.press('id:param-filter-angle');
      await app.wait(600);
      await app.press('id:curve-toggle');
      await app.waitFor('id:curve-plot', { timeout: 5000 });
      await app.wait(800);
      expect(app.accessibility('id:curve-plot')!.value).toBe('关键帧：900');
      expect(app.shows('id:curve-point-0')).toBe(false);
      expect(app.shows('id:curve-point-400')).toBe(false);
      await app.screenshot(out(`dense-keys-curve-${colorScheme}`));
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 180000);
