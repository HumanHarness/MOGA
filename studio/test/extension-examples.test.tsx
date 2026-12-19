// The example extensions with a view of their own, in the real Studio, run by scripts/test-extension-examples.ts: a camera
// sways and stands still again, an aurora is added and adjusted. What they did is read from the file they wrote.
import { test, open } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
for (const colorScheme of ['dark', 'light'] as const)
  test(
    'the example views edit a composition in Studio ' + colorScheme,
    async () => {
      const app = await open('./extension-examples-entry.tsx', {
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
      const screenshot = (name: string) => app.screenshot('../out/studio-nsh/example-' + colorScheme + '-' + name + '.png');
      const ask = async (key: string) => {
        await app.keyboard.press(key);
        await app.wait(900);
      };
      const canvas = 'id:extension-canvas';
      const press = (x: number, y: number) => app.press(canvas, { position: { x, y } });
      try {
        await app.waitFor('id:rail-chat', { timeout: 45000 });
        await app.drag('id:rail-chat', { x: 0, y: 0 });
        await app.keyboard.press('f6');
        await app.waitFor('id:tsx-phase-ready', { timeout: 18000 });
        await app.keyboard.press('f7');
        await app.waitFor(canvas, { timeout: 20000 });
        await app.wait(2500);
        await screenshot('handheld');
        await press(90, 488);
        await app.wait(1500);
        await screenshot('handheld-added');
        await ask('f1');
        await press(290, 488);
        await app.wait(1500);
        await ask('f2');

        await app.keyboard.press('f8');
        await app.wait(3500);
        await screenshot('aurora');
        await press(100, 528);
        await app.wait(2500);
        await ask('f3');
        await app.keyboard.press('f9');
        await app.wait(1500);
        await press(200, 225);
        await app.wait(1500);
        await screenshot('aurora-adjusted');
        await ask('f4');

        await app.keyboard.press('f5');
        await app.wait(3500);
        await screenshot('ease');
        // a ready curve on every segment
        await press(260, 310);
        await press(200, 474);
        await app.wait(1500);
        await ask('f10');
        // then one of its own on the last segment alone
        await press(88, 432);
        await app.wait(600);
        await press(172, 472);
        await app.wait(600);
        await press(100, 200);
        await app.wait(300);
        await press(52, 384); // keeps it, which moves the rest down a row
        await app.wait(600);
        await screenshot('ease-dragged');
        await press(200, 586);
        await app.wait(1500);
        await ask('f11');
        await screenshot('ease-kept');
        await press(52, 456); // and forgets it, for the next theme
        await app.wait(600);

        await app.keyboard.press('Shift+F5');
        await app.wait(3500);
        await screenshot('comfyui');
        await press(200, 106);
        await app.wait(1500);
        await screenshot('comfyui-chosen');
        await press(200, 274); // runs it again
        await app.wait(9000);
        await screenshot('comfyui-made');
        await press(200, 534); // into the composition
        await app.wait(3000);
        await screenshot('comfyui-added');
        await app.keyboard.press('F12');
        await app.wait(1500);
      } catch (error) {
        await screenshot('failure');
        throw error;
      }
    },
    300000,
  );
