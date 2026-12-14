// Run against a fresh node scripts/studio-seed.ts --plain project on port 8790.
// nsh test --target web test/version-grid.test.tsx
import { expect, open, test } from 'nsh/test';

for (const colorScheme of ['light', 'dark'] as const)
  test(`compare four versions with shared and independent playheads (${colorScheme})`, async () => {
    const app = await open('./version-grid-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off' },
    });
    const picture = (step: string) => app.screenshot(`../out/studio-nsh/grid-${colorScheme}-${step}.png`);
    await app.waitFor('id:panel-preview', { timeout: 30000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:tab-handle-composition-version-grid-demo', { timeout: 20000 });
      await app.wait(1200);
      await app.press('id:history-open');
      await app.waitFor('id:grid-pick', { timeout: 10000 });
      await app.press('id:grid-pick');
      await app.waitFor('id:grid-pick-3', { timeout: 5000 });
      for (const i of [0, 1, 2, 3]) await app.press(`id:grid-pick-${i}`);
      await app.wait(300);
      await picture('pick');
      await app.press('id:grid-open');
      await app.waitFor('id:stage-grid-3', { timeout: 10000 });
      expect(app.shows('id:compare-revert')).toBe(false);
      expect(app.shows('id:diff-restore')).toBe(false);
      await app.waitFor('id:grid-progress', { timeout: 15000 });
      await app.wait(1400);
      const clocks = () => app.texts().filter((s) => /^0:\d{2}\.\d$/.test(s));
      await app.waitFor('id:grid-sound-0', { timeout: 10000 });
      await app.press('id:volume');
      await app.waitFor('id:grid-silent-0');
      await app.press('id:volume');
      await app.waitFor('id:grid-sound-0');
      const initial = app.value('id:clock');
      await app.press('id:play');
      await app.wait(350);
      await app.press('id:grid-focus-2');
      await app.waitFor('id:grid-sound-2');
      expect(app.shows('id:grid-sound-0')).toBe(false);
      await app.wait(350);
      await picture('playing');
      await app.press('id:grid-all');
      await app.wait(350);
      await app.press('id:play');
      await app.wait(500);
      expect(app.value('id:clock') !== initial).toBe(true);
      await app.clear('id:clock');
      await app.type('id:clock', '2');
      await app.submit('id:clock');
      await app.wait(500);
      await picture('all');
      expect(clocks().filter((x) => x === '0:02.0').length).toBe(4);
      const rowWidth = (i: number) => app.layout(`id:grid-span-${i}`)!.width;
      expect(rowWidth(0) > rowWidth(3)).toBe(true);
      await app.press('id:grid-solo');
      await app.wait(300);
      const drag = async (i: number, fraction: number) => {
        const id = `id:grid-seek-${i}`;
        await app.drag(id, { x: (fraction - 0.5) * app.layout(id)!.width, y: 0 });
        await app.wait(300);
      };
      await drag(3, 0.25);
      expect(clocks().includes('0:01.0')).toBe(true);
      await drag(0, 0.5);
      await picture('separate');
      expect(clocks().includes('0:03.5')).toBe(true);
      expect(clocks().filter((x) => x === '0:02.0').length).toBe(2);
      const saved = clocks();
      await app.press('id:grid-event');
      await app.wait(500);
      await picture('aligned');
      expect(clocks().join(',')).toBe(saved.join(','));
      const anchor = (i: number) => app.layout(`id:grid-anchor-${i}`)!.x;
      expect(Math.abs(anchor(0) - anchor(3))).toBeLessThan(1);
      await app.clear('id:clock');
      await app.type('id:clock', '4');
      await app.submit('id:clock');
      await app.wait(300);
      expect(clocks().includes('0:01.5')).toBe(true);
      expect(clocks().includes('0:04.0')).toBe(true);
      await app.press('id:grid-time');
      await app.wait(300);
      expect(app.shows('id:grid-anchor-3')).toBe(false);
      await app.press('id:grid-progress');
      await app.wait(500);
      expect(new Set(clocks()).size >= 4).toBe(true);
      await picture('progress');
      expect(app.shows('id:grid-sound-0')).toBe(false);
      expect(app.shows('id:grid-sound-2')).toBe(false);
      const paused = app.value('id:clock');
      const width = () => app.layout('id:grid-cell-2')!.width;
      const tiled = width();
      await app.drag('id:grid-cell-2', { x: 0, y: 0 });
      await app.wait(500);
      await picture('focus');
      expect(width() > tiled).toBe(true);
      await app.press('id:grid-focus-0');
      await app.wait(500);
      await picture('switch');
      await app.press('id:grid-all');
      await app.wait(500);
      expect(width()).toBe(tiled);
      await picture('back');
      expect(app.value('id:clock')).toBe(paused);
      await app.press('id:history-open');
      await app.press('id:grid-pick');
      await app.press('id:grid-pick-3');
      await app.press('id:grid-open');
      await app.waitUntil(() => !app.shows('id:stage-grid-3'), { timeout: 5000 });
      expect(app.shows('id:stage-grid-2')).toBe(true);
      expect(app.shows('id:grid-row-3')).toBe(false);
      await app.press('id:history-open');
      await app.press('id:grid-pick');
      await app.press('id:grid-pick-2');
      await app.press('id:grid-open');
      await app.waitUntil(() => !app.shows('id:stage-grid-2'), { timeout: 5000 });
      expect(app.shows('id:stage-grid-1')).toBe(true);
      await app.press('id:diff-close');
      await app.waitFor('id:stage', { timeout: 10000 });
      expect(app.shows('id:version-grid')).toBe(false);
    } finally {
      await app.keyboard.press('f7');
      await app.wait(500);
    }
  }, 240000);
