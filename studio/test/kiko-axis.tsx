// The preview's 3D handles on a disposable copy of Kiko's depth (#2000; scripts/test-kiko.ts --axis checks what was
// written and reads it back as an agent and an MCP client do). The card is picked and one arrow dragged at 0 s (the
// orbit camera films), 1.5 s (no camera: the card sees through its own 50 mm lens) and 2 s (the detail camera), then
// one ring at each of them: about the world's Y at 0 s, then, the tools menu switched to local axes, about its own Z
// at 1.5 s and its own X at 2 s; the flat caption has no handles. Only navigation and seeking use test shortcuts
// (kiko-entry.tsx: f8 0 s, f11 1.5 s, f10 2 s). At 0 s X and Z run nearly the same way on the frame, so the drag there
// is along Y. Checked by hand, as the native agent cannot hold a drag: Escape during a drag (the card springs back,
// nothing written), the middle button or the Alt wheel during a drag (the drag ends, written as drawn, before the
// camera tool's pan or dolly begins), a press on the anchor with ⌘ (the transform box moves the anchor; the handles do
// not take it), and Shift during a ring's drag (15° steps).
import { open, test, expect } from 'nsh/test';

const stack = (id: string) => ({ t: 'stack', id, tabs: [id] });
/** The drags, in order: the moment's key, the axis and how far along the arrow (screen points). */
export const AXIS_DRAGS = [
  { key: 'f8', at: 0, axis: 'y', by: -28 },
  { key: 'f11', at: 1.5, axis: 'z', by: 30 },
  { key: 'f10', at: 2, axis: 'x', by: 36 },
] as const;
/** Then the rings: the moment's key, the axes, the ring and how far round it (screen points). */
export const RING_DRAGS = [
  { key: 'f8', at: 0, space: 'world', axis: 'y', by: 40 },
  { key: 'f11', at: 1.5, space: 'local', axis: 'z', by: 40 },
  { key: 'f10', at: 2, space: 'local', axis: 'x', by: -40 },
] as const;

export function checkAxis(server: string, colorScheme: 'dark' | 'light', reopen: boolean) {
  test(
    'Kiko axis handles ' + (reopen ? 'reopen' : 'drag'),
    async () => {
      const app = await open('./kiko-entry.tsx', {
        platform: 'macos',
        locale: 'zh-CN',
        colorScheme,
        network: 'live',
        width: 1500,
        height: 1100,
        storage: {
          'moga.tabs': JSON.stringify({ width: 330 }),
          'moga.server': server,
          'moga.launcher': 'off',
          'moga.ask-analytics': 'off',
          'moga.timeline.columns': JSON.stringify({ off: true, solo: true, locked: true, muted: true, sync: true, depth: true, blur: true, parent: true }),
          'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
          'moga.layout.v2': JSON.stringify({
            layout: { t: 'split', id: 'root', axis: 'col', kids: [stack('preview'), stack('timeline')] },
            fronts: {},
            sizes: { root: [664, 410] },
            homes: {},
            floating: [],
          }),
        },
      });
      const shot = async (s: string) => {
        await app.wait(600);
        await app.screenshot('../out/2000r/axis-' + colorScheme + '-' + s + '.png');
      };
      const pick = async (id: string) => {
        await app.drag('id:timeline-clip-' + id, { x: 0, y: 0 });
        await app.waitFor('id:picked-box-' + id, { timeout: 10000 });
        await app.wait(900);
      };
      await app.waitFor('id:rail-preview', { timeout: 50000 });
      await app.keyboard.press('f6');
      await app.waitFor('id:tsx-layer-kiko', { timeout: 30000 });
      await app.wait(1300);
      // the flat caption, the control: picked, it has its box and no arrows or rings
      await pick('caption');
      for (const a of ['x', 'y', 'z']) {
        expect(app.shows('id:axis-handle-' + a)).toBe(false);
        expect(app.shows('id:axis-ring-' + a)).toBe(false);
      }
      await shot(reopen ? 'caption-reopened' : 'caption');
      await pick('card');
      for (const d of AXIS_DRAGS) {
        await app.keyboard.press(d.key);
        await app.wait(1200);
        const mark = 'id:axis-handle-' + d.axis;
        await app.waitFor(mark, { timeout: 10000 });
        for (const a of ['x', 'y', 'z']) {
          expect(app.shows('id:axis-handle-' + a)).toBe(true);
          expect(app.shows('id:axis-ring-' + a)).toBe(true);
        }
        await shot((reopen ? 'reopened-' : '') + d.at + 's');
        if (reopen) continue;
        // along the arrow: from the box's middle (near its anchor) out through the mark
        const box = app.layout('id:picked-box-card')!;
        const m = app.layout(mark)!;
        const [dx, dy] = [m.x + m.width / 2 - (box.x + box.width / 2), m.y + m.height / 2 - (box.y + box.height / 2)];
        const n = Math.hypot(dx, dy) || 1;
        await app.drag(mark, { x: (dx / n) * d.by, y: (dy / n) * d.by });
        await app.wait(2200);
        expect(app.shows('id:tsx-refused')).toBe(false);
        await shot(d.at + 's-dragged');
      }
      if (reopen) return;
      let space = 'world';
      for (const d of RING_DRAGS) {
        await app.keyboard.press(d.key);
        await app.wait(1200);
        if (d.space !== space) {
          // the axes switched in the preview's tools menu, then the menu closed by its own button
          await app.press('id:preview-tools');
          await app.waitFor('id:axis-space-' + d.space, { timeout: 5000 });
          await app.press('id:axis-space-' + d.space);
          await app.wait(300);
          await app.press('id:preview-tools');
          await app.wait(900);
          space = d.space;
        }
        const mark = 'id:axis-ring-' + d.axis;
        await app.waitFor(mark, { timeout: 10000 });
        await shot('ring-' + d.space + '-' + d.at + 's');
        // round the ring from its mark: across the line from the box's middle, and a little along it (a ring seen
        // nearly edge on is a line, turned by a drag along it)
        const box = app.layout('id:picked-box-card')!;
        const m = app.layout(mark)!;
        const [rx, ry] = [m.x + m.width / 2 - (box.x + box.width / 2), m.y + m.height / 2 - (box.y + box.height / 2)];
        const n = Math.hypot(rx, ry) || 1;
        const [dx, dy] = [(-ry / n + (0.6 * rx) / n) / 1.17, (rx / n + (0.6 * ry) / n) / 1.17];
        await app.drag(mark, { x: dx * d.by, y: dy * d.by });
        await app.wait(2200);
        expect(app.shows('id:tsx-refused')).toBe(false);
        await shot('ring-' + d.space + '-' + d.at + 's-turned');
      }
    },
    180000,
  );
}
