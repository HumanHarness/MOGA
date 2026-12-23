// A clip moved entirely past its composition's end stays on the timeline (docs/decisions/timeline.md#beyond): the lanes
// scroll on to its end at the zoom that fits the composition, what lies past the composition's end is drawn in the outside tone, and the playhead stays inside
// the composition. Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node
// scripts/studio-seed.ts --tracks), whose `cut` (6 s) it changes and puts back:
// nsh test --target web test/timeline-past-end.test.tsx. Pictures land in out/studio-nsh/timeline-past-end-*.png.
import { expect, open, test } from 'nsh/test';
import { openTimeline } from './open-timeline';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const STORAGE = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' };

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a clip past the composition's end is seen on the timeline (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1600, height: 1000, colorScheme, network: 'live', storage: STORAGE });
    await openTimeline(app, 'cut');
    const a = app.layout('id:timeline-clip-v1/shot-a')!;
    const clip = 'id:timeline-clip-v1/shot-b';
    const bar = 'id:timeline-time-scroll';
    const scrollEnd = () => app.drag(bar, { x: app.layout(bar)!.width, y: 0 });
    const atStart = () => Math.abs(app.layout('id:timeline-time-thumb')!.x - app.layout(bar)!.x) < 2;
    await app.drag('id:timeline-clip-over-v1/shot-b', { x: a.width * 1.1, y: 0 });
    try {
      // the zoom stays where the composition fits; the scrollbar shows there is more, and scrolls on to shot-b
      await app.waitFor('id:timeline-time-thumb', { timeout: 5000 });
      await scrollEnd();
      await app.wait(600);
      await app.waitFor('id:timeline-lanes-past-end', { timeout: 5000 });
      await app.wait(400);
      const lanes = app.layout('id:timeline-lanes-window')!;
      const b = app.layout(clip)!;
      const past = app.layout('id:timeline-lanes-past-end')!;
      // scrolled to the end: shot-b is inside the lanes' window, as long as shot-a, and the outside tone starts before it (6 s)
      expect(b.x).toBeGreaterThanOrEqual(lanes.x - 1);
      expect(b.x + b.width).toBeLessThanOrEqual(lanes.x + lanes.width + 1);
      expect(Math.abs(b.width - a.width)).toBeLessThan(3);
      expect(b.x).toBeGreaterThan(past.x + 1);
      expect(Math.abs(past.x + past.width - b.x - b.width)).toBeLessThan(3);
      await app.wait(300);
      await app.screenshot(`../out/studio-nsh/timeline-past-end-${colorScheme}.png`);
      await app.press('id:timeline-zoom-fit');
      await app.waitUntil(atStart);
      await scrollEnd();
      await app.waitUntil(() => !atStart());
      // The playhead at zero is outside this page. Starting playback should bring it back.
      await app.press('id:play');
      await app.waitUntil(atStart);
      await app.press('id:play');
      await scrollEnd();
      await app.waitUntil(() => !atStart());
      // the playhead dragged along the ruler past the end stops at the composition's last frame, not out there
      const ruler = app.layout('id:timeline-ruler')!;
      await app.drag('id:timeline-ruler', { x: ruler.width / 2 - 4, y: 0 });
      await app.waitFor('id:timeline-playhead');
      const head = app.layout('id:timeline-playhead')!;
      expect(head.x).toBeLessThan(past.x + 1);
      expect(head.x).toBeGreaterThan(past.x - lanes.width / 180 - 3);
      await app.drag('id:timeline-range-bar', { x: ruler.width / 2 - 4, y: 0 });
      await app.waitFor('id:timeline-work-area');
      const area = app.layout('id:timeline-work-area')!;
      expect(Math.abs(area.x + area.width - past.x)).toBeLessThan(2);
    } finally {
      await app.keyboard.press('mod+z');
    }
    await app.waitUntil(() => !app.shows('id:timeline-lanes-past-end'), { timeout: 5000 });
  }, 120000);
}
