// A view an extension draws itself, in the real Studio, run by scripts/test-extension-view.ts: it draws, edits the
// selected element, takes typing, is replaced by a saved version, outlives a version that does not start and an endless
// loop, and says so when it runs out of memory. The view is an app of its own, so what it did is read from the file it
// wrote (the script's steps) and the pictures.
import { test, open, expect } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
for (const colorScheme of ['dark', 'light'] as const)
  test(
    'a view draws itself, edits, and is replaced in Studio ' + colorScheme,
    async () => {
      const app = await open('./extension-view-entry.tsx', {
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
      const screenshot = (name: string) => app.screenshot('../out/studio-nsh/view-' + colorScheme + '-' + name + '.png');
      const ask = async (key: string) => {
        await app.keyboard.press(key);
        await app.wait(900);
      };
      const canvas = 'id:extension-canvas';
      // the rows of the view (scripts/test-extension-view.ts), 40 points each
      const press = (row: number) => app.press(canvas, { position: { x: 60, y: row * 40 + 20 } });
      try {
        await app.waitFor('id:rail-chat', { timeout: 45000 });
        await app.drag('id:rail-chat', { x: 0, y: 0 });
        await app.keyboard.press('f6');
        await app.waitFor('id:tsx-phase-ready', { timeout: 18000 });
        await app.keyboard.press('f7');
        await app.waitFor(canvas, { timeout: 20000 });
        await app.wait(2500);
        await screenshot('drawn');

        await press(1);
        await app.wait(700);
        await ask('f1');

        // typing goes to its field, spaces and all, and not to the Studio's shortcuts
        await press(2);
        await app.wait(300);
        for (const key of ['a', 'space', 'b']) await app.keyboard.press(key);
        await app.wait(700);
        await screenshot('typed');
        await ask('f2');

        await ask('f3');
        await app.waitFor('text:Error: boom', { timeout: 4000 });
        await screenshot('start-fails');
        await press(1);
        await app.wait(700);
        await ask('f1');

        await ask('f4');
        await app.wait(2500);
        expect(app.shows('id:extension-notice-broken')).toBe(false);
        await screenshot('second');

        // an endless loop is cut, and the view goes on
        await press(3);
        await app.wait(800);
        await press(1);
        await app.wait(700);
        await ask('f5');

        await press(4);
        await app.waitFor('id:extension-notice-stopped', { timeout: 20000 });
        await screenshot('out-of-memory');
        await app.press('id:extension-reopen');
        await app.wait(2500);
        await press(1);
        await app.wait(700);
        await ask('f5');

        // the interface zoom takes the view with it, and presses still land
        for (let k = 0; k < 5; k++) await app.keyboard.press('mod+=');
        await app.wait(700);
        await screenshot('zoomed');
        await press(1);
        await app.wait(700);
        await ask('f5');
        await app.keyboard.press('mod+0');
        await ask('f8');
      } catch (error) {
        await screenshot('failure');
        throw error;
      }
    },
    300000,
  );
