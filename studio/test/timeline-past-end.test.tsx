// A clip moved entirely past its composition's end stays on the timeline (docs/decisions/timeline.md#beyond): the lanes
// scroll on to its end at the zoom that fits the composition, what lies past the composition's end is drawn in the outside tone, and the playhead stays inside
// the composition. Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node
// scripts/studio-seed.ts --tracks), whose `cut` (6 s) it changes and puts back:
// nsh test --target web test/timeline-past-end.test.tsx. Pictures land in out/studio-nsh/timeline-past-end-*.png.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
// MOGA's track keys, for Alt+Shift+→ (ten frames later)
const STORAGE = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.keys.presets': JSON.stringify({ tracks: 'moga' }) };

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a clip past the composition's end is seen on the timeline (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1600, height: 1000, colorScheme, network: 'live', storage: STORAGE });
    await app.waitFor('id:rail-timeline', { timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'cut');
    await app.waitFor('id:palette-row-composition:cut', { timeout: 5000 });
    await app.press('id:palette-row-composition:cut');
    await app.wait(1000);
    if (!app.shows('id:timeline-ruler')) await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-v1/shot-b', { timeout: 10000 });
    await app.wait(600);
    // shot-b (3 to 6 s) 3 s later, ten frames a key: 6 to 9 s, all of it past cut's end
    const a = app.layout('id:timeline-clip-v1/shot-a')!;
    // a press on the clip's upper half that does not move picks it, as on its body
    await app.drag('id:timeline-clip-over-v1/shot-b', { x: 0, y: 0 });
    try {
      for (let k = 1; k <= 9; k++) {
        await app.keyboard.press('alt+shift+right');
        await app.wait(250);
      }
      // the zoom stays where the composition fits; the scrollbar shows there is more, and scrolls on to shot-b
      await app.waitFor('id:timeline-time-thumb', { timeout: 5000 });
      const bar = app.layout('id:timeline-time-scroll')!;
      await app.drag('id:timeline-time-scroll', { x: bar.width, y: 0 });
      await app.wait(600);
      await app.waitFor('id:timeline-lanes-past-end', { timeout: 5000 });
      await app.wait(400);
      const lanes = app.layout('id:timeline-lanes-window')!;
      const b = app.layout('id:timeline-clip-v1/shot-b')!;
      const past = app.layout('id:timeline-lanes-past-end')!;
      // scrolled to the end: shot-b is inside the lanes' window, as long as shot-a, and the outside tone starts where it does (6 s)
      expect(b.x).toBeGreaterThanOrEqual(lanes.x - 1);
      expect(b.x + b.width).toBeLessThanOrEqual(lanes.x + lanes.width + 1);
      expect(Math.abs(b.width - a.width)).toBeLessThan(3);
      expect(Math.abs(past.x - b.x)).toBeLessThan(3);
      await app.wait(300);
      await app.screenshot(`../out/studio-nsh/timeline-past-end-${colorScheme}.png`);
      // the playhead dragged along the ruler past the end stops at the composition's last frame, not out there
      const ruler = app.layout('id:timeline-ruler')!;
      await app.drag('id:timeline-ruler', { x: ruler.width / 2 - 4, y: 0 });
      await app.wait(200);
      const head = app.layout('id:timeline-playhead')!;
      expect(head.x).toBeLessThan(past.x + 1);
    } finally {
      // the nine nudges undone, the lanes are the composition again
      for (let k = 1; k <= 9; k++) {
        await app.keyboard.press('mod+z');
        await app.wait(250);
      }
    }
    await app.waitUntil(() => !app.shows('id:timeline-lanes-past-end'), { timeout: 5000 });
  }, 120000);
}
