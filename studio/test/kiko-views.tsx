// The preview's viewpoints on a disposable copy of Kiko's depth (#1769; scripts/test-kiko.ts --views checks what was
// written and reads it back as an agent and an MCP client do). The top and the free viewpoint at 0 s (the orbit camera
// films), 1.5 s (none does) and 2 s (the detail camera), each with both cameras' frustums and paths; the free one
// turned with the orbit tool (which moves the viewpoint and writes nothing: the script checks no move_camera went);
// then, in the top view at 1.5 s, the card's Z arrow dragged (written as from the camera, one transform_elements
// { shift: { z } }), and back to the camera. Reopened, the preview shows the camera (a viewpoint is never saved) and
// the top view again shows the card where the drag left it. Only navigation and seeking use test shortcuts
// (kiko-entry.tsx: f8 0 s, f11 1.5 s, f10 2 s).
import { open, test, expect } from 'nsh/test';

const stack = (id: string) => ({ t: 'stack', id, tabs: [id] });
export const VIEW_TIMES = [
  { key: 'f8', at: 0 },
  { key: 'f11', at: 1.5 },
  { key: 'f10', at: 2 },
] as const;

export function checkViews(server: string, colorScheme: 'dark' | 'light', reopen: boolean) {
  test(
    'Kiko viewpoints ' + (reopen ? 'reopen' : 'top and free'),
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
        await app.wait(700);
        await app.screenshot('../out/1769/views-' + colorScheme + '-' + (reopen ? 'reopened-' : '') + s + '.png');
      };
      /** The viewpoint chosen in the preview's tools menu, the menu closed again. */
      const see = async (s: string) => {
        if (!app.shows('id:viewpoint-' + s)) await app.press('id:preview-tools');
        await app.waitFor('id:viewpoint-' + s, { timeout: 5000 });
        await app.press('id:viewpoint-' + s);
        await app.wait(400);
        if (app.shows('id:viewpoint-' + s)) await app.press('id:preview-tools');
        await app.wait(1200);
      };
      /** A tool picked in the preview's tools menu (the camera's tools are there), the menu closed again. */
      const tool = async (id: string) => {
        const opened = !app.shows('id:' + id);
        if (opened) await app.press('id:preview-tools');
        await app.waitFor('id:' + id, { timeout: 5000 });
        await app.press('id:' + id);
        await app.wait(300);
        if (opened && app.shows('id:preview-tools-panel')) await app.press('id:preview-tools');
        await app.wait(400);
      };
      /** Both cameras drawn over the viewpoint: each eye marked, and which films (none from 1 s to 2 s). */
      const cameras = (at: number) => {
        const eye = (id: string) => app.shows('id:viewpoint-eye-' + id) || app.shows('id:viewpoint-eye-' + id + '-filming');
        expect(eye('orbit')).toBe(true);
        expect(eye('detail')).toBe(true);
        expect(app.shows('id:viewpoint-eye-orbit-filming')).toBe(at < 1);
        expect(app.shows('id:viewpoint-eye-detail-filming')).toBe(at >= 2);
      };
      await app.waitFor('id:rail-preview', { timeout: 50000 });
      await app.keyboard.press('f6');
      await app.waitFor('id:tsx-layer-kiko', { timeout: 30000 });
      await app.wait(1300);
      // a viewpoint is never saved: opened again, the preview shows the camera
      expect(app.shows('id:viewpoint-chip')).toBe(false);
      await shot('camera');
      await app.drag('id:timeline-clip-card', { x: 0, y: 0 });
      await app.waitFor('id:picked-box-card', { timeout: 10000 });
      for (const s of reopen ? ['top'] : ['top', 'free']) {
        await see(s);
        expect(app.shows('id:viewpoint-chip')).toBe(true);
        expect(app.shows('id:viewpoint-overlay')).toBe(true);
        for (const t of VIEW_TIMES) {
          await app.keyboard.press(t.key);
          await app.wait(1400);
          cameras(t.at);
          await shot(s + '-' + t.at + 's');
        }
      }
      if (reopen) return;
      // the free viewpoint turned with the orbit tool: the view moves, the cameras stay (nothing written)
      await tool('camera-motion-orbit');
      await app.drag('id:stage-frame', { x: 120, y: 40 });
      await app.wait(1500);
      cameras(2);
      await shot('free-orbited');
      // back to the select tool, then the top view at 1.5 s: the card's Z arrow dragged
      await tool('camera-motion-select');
      await see('top');
      await app.keyboard.press('f11');
      await app.wait(1400);
      const mark = 'id:axis-handle-z';
      await app.waitFor(mark, { timeout: 10000 });
      await shot('top-1.5s-picked');
      const box = app.layout('id:picked-box-card')!;
      const m = app.layout(mark)!;
      const [dx, dy] = [m.x + m.width / 2 - (box.x + box.width / 2), m.y + m.height / 2 - (box.y + box.height / 2)];
      const n = Math.hypot(dx, dy) || 1;
      await app.drag(mark, { x: (dx / n) * 40, y: (dy / n) * 40 });
      await app.wait(2200);
      expect(app.shows('id:tsx-refused')).toBe(false);
      await shot('top-1.5s-dragged');
      // back to the camera by the header's chip: the card seen as it renders
      await app.press('id:viewpoint-chip');
      await app.wait(1200);
      expect(app.shows('id:viewpoint-chip')).toBe(false);
      expect(app.shows('id:viewpoint-overlay')).toBe(false);
      await shot('camera-after');
    },
    240000,
  );
}
