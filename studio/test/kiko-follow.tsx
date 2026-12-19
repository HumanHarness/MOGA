// Run against a disposable copy of the Kiko acceptance project (node scripts/test-kiko.ts --follow, issue 627).
// A camera with a baked path is made to follow Kiko from its transform group, its spring set by hand, undone and
// redone; reopened, the follow is still there, and stopping it brings the baked path back. Only navigation uses
// test shortcuts.
import { open, test, expect } from 'nsh/test';

const stack = (id: string) => ({ t: 'stack', id, tabs: [id] });
export function checkFollow(server: string, colorScheme: 'dark' | 'light', reopen: boolean) {
  test(
    'Kiko camera follow ' + (reopen ? 'reopen' : 'edit'),
    async () => {
      const app = await open('./kiko-entry.tsx', {
        platform: 'macos',
        locale: 'zh-CN',
        colorScheme,
        network: 'live',
        width: 1500,
        height: 1100,
        storage: {
          'moga.tabs': JSON.stringify({ width: 380 }),
          'moga.server': server,
          'moga.launcher': 'off',
          'moga.ask-analytics': 'off',
          'moga.timeline.columns': JSON.stringify({ off: true, solo: true, locked: true, muted: true, sync: true, depth: true, blur: true, parent: true }),
          'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
          'moga.layout.v2': JSON.stringify({
            layout: { t: 'split', id: 'root', axis: 'col', kids: [stack('preview'), stack('timeline')] },
            fronts: {},
            sizes: { root: [600, 474] },
            homes: {},
            floating: [],
          }),
        },
      });
      const press = async (id: string) => {
        await app.waitFor('id:' + id, { timeout: 10000 });
        await app.press('id:' + id);
        await app.wait(450);
      };
      const shot = async (s: string) => {
        await app.wait(900);
        await app.screenshot('../out/627/kiko-follow-' + colorScheme + '-' + s + '.png');
      };
      const number = async (id: string, value: string) => {
        await press(id);
        await app.waitFor('id:' + id + '-input', { timeout: 5000 });
        for (let i = 0; i < 6; i++) await app.keyboard.press('backspace');
        await app.type('id:' + id + '-input', value);
        await app.submit('id:' + id + '-input');
        await app.wait(900);
      };
      await app.waitFor('id:rail-preview', { timeout: 50000 });
      await app.keyboard.press('f6');
      await app.waitFor('id:tsx-layer-kiko', { timeout: 30000 });
      await app.wait(1300);
      if (app.shows('id:error-notice-close')) await press('error-notice-close');
      await app.waitFor('id:timeline-clip-cam', { timeout: 10000 });
      await app.drag('id:timeline-clip-cam', { x: 0, y: 0 });
      await app.wait(800);
      if (!app.shows('id:camera-follow-pick-cam')) await press('camera-transform-cam');
      await app.waitFor('id:camera-follow-pick-cam', { timeout: 10000 });
      const bounce = 'camera-follow-bounce-cam';
      if (!reopen) {
        expect(app.shows('id:' + bounce)).toBe(false);
        await shot('start');
        // follow Kiko: the baked path is parked and the position rows become its offset
        await press('camera-follow-pick-cam');
        await app.wait(500);
        await shot('menu');
        await app.press(app.shows('role:option[kiko]') ? 'role:option[kiko]' : 'id:camera-follow-pick-cam-item-kiko');
        await app.waitFor('id:' + bounce, { timeout: 10000 });
        expect(app.shows('id:camera-follow-parked-cam')).toBe(true);
        expect(app.shows('id:camera-follow-offset-cam')).toBe(true);
        await shot('following');
        await number(bounce, '0.3');
        await number('camera-follow-duration-cam', '0.8');
        await shot('spring');
        // undo the lag, then the bounce, then redo both: one write each
        await press('playbar-undo');
        await press('playbar-undo');
        await app.wait(700);
        expect(app.shows('id:' + bounce)).toBe(true);
        await shot('undone');
        await press('playbar-redo');
        await press('playbar-redo');
        await app.wait(700);
        await app.keyboard.press('f11');
        await app.wait(900);
        await shot('redone');
        expect(app.shows('id:tsx-refused')).toBe(false);
      } else {
        // reopened from what was saved: still following Kiko with its spring, the baked path kept
        await app.waitFor('id:' + bounce, { timeout: 10000 });
        expect(app.shows('id:camera-follow-parked-cam')).toBe(true);
        await shot('reopened');
        await press('camera-follow-clear-cam');
        await app.wait(900);
        expect(app.shows('id:' + bounce)).toBe(false);
        await shot('stopped');
        expect(app.shows('id:tsx-refused')).toBe(false);
      }
    },
    180000,
  );
}
