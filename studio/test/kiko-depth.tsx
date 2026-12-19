// Run against a disposable copy of the Kiko acceptance project. Only navigation and seeking use test shortcuts.
import { open, test, expect } from 'nsh/test';

const stack = (id: string) => ({ t: 'stack', id, tabs: [id] });
export function checkDepth(server: string, colorScheme: 'dark' | 'light', reopen: boolean) {
  const kind = 'depth';
  test(
    'Kiko layer depth ' + (reopen ? 'reopen' : 'edit'),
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
      const press = async (id: string) => {
        await app.waitFor('id:' + id, { timeout: 10000 });
        await app.press('id:' + id);
        await app.wait(350);
      };
      const shot = async (s: string) => {
        await app.wait(600);
        await app.screenshot('../out/studio-nsh/kiko-' + kind + '-' + colorScheme + '-' + s + '.png');
      };
      await app.waitFor('id:rail-preview', { timeout: 50000 });
      await app.keyboard.press('f6');
      await app.waitFor('id:tsx-layer-kiko', { timeout: 30000 });
      await app.wait(1300);
      if (app.shows('id:error-notice-close')) await press('error-notice-close');

      await shot(reopen ? 'reopened' : 'start');
      if (colorScheme === 'dark') {
        await app.drag('id:timeline-clip-card', { x: 0, y: 0 });
        await app.waitFor('id:picked-box-card', { timeout: 10000 });
        await app.wait(950);
        const frame = app.layout('id:stage-frame')!;
        const box = app.layout('id:picked-box-card')!;
        // At frame 0 the projected card spans x=679..952 in the 1080-wide composition.
        // A 1920-wide fallback puts the handles over Kiko, even though the render is right.
        expect(Math.abs(frame.width / frame.height - 2) < 0.02).toBe(true);
        expect(Math.abs((box.x - frame.x) / frame.width - 679 / 1080) < 0.025).toBe(true);
        expect(Math.abs(box.width / frame.width - 273 / 1080) < 0.025).toBe(true);
        await shot(reopen ? 'selected-restored' : 'selected');
      }
      await press('tsx-layer-card-properties');
      const pivot = 'id:tsx-value-card-originZ-key';
      await app.waitFor(pivot);
      expect(app.shows('id:tsx-value-card-rotateY-key')).toBe(true);
      await shot(reopen ? 'restored' : '3d');
      if (!reopen) {
        await press('tsx-value-card-originZ-key');
        await app.wait(700);
        await shot('key');
        await press('timeline-depth-card');
        await app.wait(750);
        await shot('flat');
        expect(app.shows(pivot)).toBe(false);
        expect(app.shows('id:tsx-value-card-rotateY-key')).toBe(false);
        expect(app.shows('id:tsx-value-card-rotate-key')).toBe(true);
        await press('playbar-undo');
        await app.waitFor(pivot);
        await press('playbar-redo');
        await app.wait(750);
        expect(app.shows(pivot)).toBe(false);
        await app.keyboard.press('f11');
        await app.scroll('id:tsx-rows', -115);
        await app.wait(400);
        await press('tsx-depth-card');
        await app.waitFor(pivot);
      }
      await app.keyboard.press('f11');
      await app.scroll('id:tsx-rows', reopen ? 125 : 230);
      await app.wait(500);
      await shot(reopen ? 'default-restored' : 'default');
      await app.keyboard.press('f10');
      await shot(reopen ? 'cut-restored' : 'cut');
      expect(app.shows(pivot)).toBe(true);
      expect(app.shows('id:tsx-refused')).toBe(false);
      if (!reopen) {
        // #1768: the orbit tool turns about the point of the scene under the press (Kiko, at the frame's centre), asked
        // of the native stage once; scripts/test-kiko.ts checks the move_camera it wrote and takes it back before the
        // project is reopened
        if (!app.shows('id:camera-tool-orbit')) await press('preview-tools');
        await press('camera-tool-orbit');
        await app.drag('id:stage-frame', { x: 60, y: 0 });
        await app.wait(2500);
        await shot('orbit');
      }
    },
    150000,
  );
}
