// The wind controller (examples/extensions/wind) in the real Studio, run by scripts/test-extension-panel.ts, which serves a
// project with it enabled, saves its code on request (/test/save) and checks the files afterwards.
import { test, open, expect } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
for (const colorScheme of ['dark', 'light'] as const)
  test(
    'steer, cancel, write and replace the wind controller in Studio ' + colorScheme,
    async () => {
      const app = await open('./extension-panel-entry.tsx', {
        locale: 'zh-CN',
        width: 1440,
        height: 920,
        colorScheme,
        network: 'live',
        storage: {
          'moga.server': SERVER,
          'moga.ask-analytics': 'off',
          'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
          'moga.launcher': 'off',
          'moga.extensions': 'true',
        },
      });
      const screenshot = (name: string) => app.screenshot('../out/studio-nsh/wind-' + colorScheme + '-' + name + '.png');
      const KEYS = { undo: 'f1', unchanged: 'f2', written: 'f3', break: 'f4', fix: 'f5', reset: 'f10' };
      const ask = async (what: keyof typeof KEYS) => {
        await app.keyboard.press(KEYS[what]);
        await app.wait(700);
      };
      const pad = 'id:extension-pad-0.0';
      try {
        await app.waitFor('id:rail-chat', { timeout: 45000 });
        await app.drag('id:rail-chat', { x: 0, y: 0 });
        await app.keyboard.press('f6');
        await app.waitFor('id:tsx-phase-ready', { timeout: 18000 });
        await app.keyboard.press('f7');
        await app.waitFor(pad, { timeout: 20000 });
        await app.waitFor('id:extension-parameters');
        try {
          await app.waitFor('id:stage-ready', { timeout: 60000 });
        } catch (error) {
          if (!app.shows('id:stage-retry')) throw error;
          await app.press('id:stage-retry');
          await app.waitFor('id:stage-ready', { timeout: 40000 });
        }
        await app.keyboard.press('f9');
        await app.wait(900);
        await screenshot('before');

        // the keyboard steers it too: what is held shows on the stage, and Escape drops it
        await app.drag(pad, { x: 0, y: 0 });
        await app.waitFor('id:extension-remap', { timeout: 20000 });
        await ask('undo');
        await app.waitFor('id:stage-ready', { timeout: 40000 });
        await app.wait(800);
        await app.keyboard.press('f9');
        for (const key of ['up', 'up', 'up', 'up', 'up', 'up']) await app.keyboard.press(key);
        // six steps up from where the file has it: 3/4 of the way to the right edge, half way up
        await app.waitFor('text:-53°  ·  500');
        await app.wait(900);
        await screenshot('preview');
        await app.keyboard.press('escape');
        await app.wait(700);
        await ask('unchanged');
        await screenshot('cancelled');

        await app.drag(pad, { x: 70, y: 60 });
        await app.wait(2500);
        await app.keyboard.press('f9');
        await app.wait(700);
        await screenshot('written');
        await ask('written');

        await ask('break');
        await app.waitFor('id:extension-notice-broken', { timeout: 20000 });
        await screenshot('broken');
        await ask('fix');
        await app.waitFor('text:Version 2', { timeout: 20000 });
        expect(app.shows('id:extension-notice-broken')).toBe(false);
        expect(app.shows('id:extension-parameters')).toBe(true);
        await screenshot('replaced');

        await app.keyboard.press('f8');
        await app.waitFor('id:extension-attr-direction');
        await app.wait(500);
        await screenshot('layer');
        await ask('reset');
      } catch (error) {
        await screenshot('failure');
        throw error;
      }
    },
    300000,
  );
