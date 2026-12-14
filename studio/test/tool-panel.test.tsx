// A copy of examples/tobs with layers.tsx and the Orbit tool from docs/decisions/tool-panels.md.
import { test, open } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
for (const colorScheme of ['dark', 'light'] as const)
  test(
    'preview, cancel and apply a tool gesture in Studio ' + colorScheme,
    async () => {
      const app = await open('./tool-panel-entry.tsx', {
        locale: 'zh-CN',
        width: 1440,
        height: 920,
        colorScheme,
        network: 'live',
        storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off' },
      });
      const screenshot = (name: string) => app.screenshot('../out/studio-nsh/tool-' + colorScheme + '-' + name + '.png');
      try {
        await app.waitFor('id:rail-chat', { timeout: 45000 });
        await app.drag('id:rail-chat', { x: 0, y: 0 });
        await app.keyboard.press('f6');
        await app.waitFor('id:tsx-phase-ready', { timeout: 18000 });
        await app.keyboard.press('f7');
        await app.waitFor('id:tool-pad', { timeout: 10000 });
        try {
          await app.waitFor('id:stage-ready', { timeout: 60000 });
        } catch (error) {
          if (!app.shows('id:stage-retry')) throw error;
          await screenshot('stage-timeout');
          await app.press('id:stage-retry');
          await app.waitFor('id:stage-ready', { timeout: 40000 });
        }
        await screenshot('before');
        await app.drag('id:tool-pad', { x: 60, y: 80 });
        await app.waitFor('id:tool-take');
        await app.wait(550);
        await screenshot('preview');
        await app.press('id:tool-cancel');
        await app.waitFor('id:tool-take', { state: 'gone' });
        await app.waitFor('id:stage-ready', { timeout: 40000 });
        await app.wait(450);
        await app.drag('id:tool-pad', { x: colorScheme === 'dark' ? -70 : 42, y: 60 });
        await app.waitFor('id:tool-take');
        await app.press('id:tool-apply');
        await app.waitFor('id:tool-saved', { timeout: 30000 });
        await screenshot('saved');
        if (colorScheme === 'light') {
          await app.keyboard.press('f8');
          await app.waitFor('text:badge · rotate + scale', { timeout: 20000 });
          await screenshot('reloaded');
          await app.keyboard.press('f9');
          await app.waitFor('id:tsx-phase-ready', { timeout: 18000 });
          await app.keyboard.press('f10');
          await app.waitFor('id:camera-pad', { timeout: 20000 });
          await app.waitFor('id:stage-ready', { timeout: 60000 });
          await app.wait(450);
          await screenshot('rig');
          await app.drag('id:camera-pad', { x: 17, y: 85 });
          await app.waitFor('id:camera-draft');
          await app.wait(600);
          await screenshot('diagonal');
          await app.press('id:camera-cancel');
          await app.press('id:camera-a');
          await app.waitFor('id:camera-draft');
          await app.press('id:camera-cancel');
          await app.press('id:camera-pull');
          await app.waitFor('id:camera-draft');
          await app.wait(600);
          await screenshot('pull');
          await app.press('id:camera-apply');
          await app.waitFor('id:camera-saved', { timeout: 30000 });
          await app.keyboard.press('f5');
          await app.waitFor('id:inline-camera', { timeout: 18000 });
          await app.waitFor('id:stage-ready', { timeout: 60000 });
          await screenshot('inline');
          await app.press('id:camera-record');
          await app.waitFor('id:camera-recording');
          await app.wait(550);
          await app.drag('id:camera-pad', { x: 24, y: 32 });
          await app.wait(400);
          await screenshot('recording');
          await app.drag('id:camera-pad', { x: -42, y: 14 });
          await app.wait(400);
          await app.press('id:camera-stop');
          await app.waitFor('id:camera-take');
          await screenshot('take');
          await app.press('id:camera-replay');
          await app.waitFor('id:camera-recording');
          await screenshot('replay');
          if (app.shows('id:camera-stop')) await app.press('id:camera-stop');
          await app.waitFor('id:camera-take');
          await app.press('id:camera-apply');
          await app.waitFor('id:camera-saved', { timeout: 30000 });
          await app.scroll('id:tsx-rows', 440);
          await app.press('id:tsx-layer-badge');
          await app.press('id:tsx-node-ring');
          await app.waitFor('id:tsx-value-ring-w-slider');
          await app.scroll('id:tsx-rows', 260);
          await app.press('id:tsx-value-ring-w-key');
          await app.waitFor('id:tsx-phase-ready', { timeout: 16000 });
          await app.wait(600);
          await screenshot('slider');
          await app.keyboard.press('f4');
          await app.waitFor('id:inline-parameters', { timeout: 18000 });
          await app.waitFor('id:stage-ready', { timeout: 60000 });
          await app.wait(550);
          await screenshot('component');
          await app.press('id:camera-record');
          await app.waitFor('id:camera-recording');
          await app.drag('id:camera-pad', { x: 44, y: -52 });
          await app.wait(500);
          await screenshot('component-live');
          await app.drag('id:camera-pad', { x: -42, y: 32 });
          await app.wait(400);
          await app.press('id:camera-stop');
          await app.waitFor('id:camera-take');
          await app.press('id:camera-apply');
          await app.waitFor('id:camera-saved', { timeout: 30000 });
          await app.press('id:inline-picker');
          await app.press('text:Balance');
          await app.waitFor('id:parameter-slider');
          await app.drag('id:parameter-slider', { x: 40, y: 0 });
          await app.waitFor('id:camera-draft');
          await app.wait(500);
          await screenshot('linked');
          await app.press('id:parameter-key');
          await app.waitFor('id:camera-saved', { timeout: 30000 });
          await app.keyboard.press('f3');
          await app.waitFor('id:input-source', { timeout: 20000 });
          await app.waitFor('id:stage-ready', { timeout: 40000 });
          await app.wait(450);
          await screenshot('sources');
          await app.press('id:input-preview');
          await app.waitFor('id:camera-recording', { timeout: 16000 });
          await app.wait(700);
          await app.press('id:camera-stop');
          await app.waitFor('id:camera-draft');
          await app.press('id:parameter-key');
          await app.waitFor('id:camera-saved', { timeout: 30000 });
          await app.waitFor('id:stage-ready', { timeout: 40000 });
          await app.wait(600);
          await app.press('id:camera-record');
          await app.waitFor('id:camera-recording', { timeout: 16000 });
          await app.wait(1400);
          await screenshot('music-live');
          await app.press('id:camera-stop');
          await app.waitFor('id:camera-take');
          await app.press('id:camera-apply');
          await app.waitFor('id:camera-saved', { timeout: 30000 });
          await screenshot('music-saved');
          await app.keyboard.press('f2');
          await app.waitFor('id:console', { timeout: 30000 });
          await app.waitFor('id:stage-ready', { timeout: 60000 });
          await app.wait(600);
          await screenshot('console');
          await app.press('id:console-record');
          await app.waitFor('id:console-running', { timeout: 20000 });
          await app.drag('id:console-motion', { x: 40, y: 0 });
          await app.wait(850);
          await screenshot('console-live');
          await app.press('id:console-stop');
          await app.waitFor('id:console-take');
          await app.press('id:console-replay');
          await app.waitFor('id:console-take', { timeout: 45000 });
          await app.press('id:console-apply');
          await app.waitFor('id:console-saved', { timeout: 30000 });
          await app.waitFor('id:stage-ready', { timeout: 60000 });
          await app.wait(550);
          await screenshot('console-saved');
          await app.press('id:console-track');
          await app.press('text:pulse/radius');
          await app.wait(400);
          await screenshot('solo');
          await app.press('id:console-record');
          await app.waitFor('id:console-running', { timeout: 20000 });
          await app.drag('id:console-motion', { x: -50, y: 0 });
          await app.wait(550);
          await app.press('id:console-stop');
          await app.waitFor('id:console-take');
          await app.press('id:console-apply');
          await app.waitFor('id:console-saved', { timeout: 30000 });
        }
      } catch (error) {
        await screenshot('failure');
        throw error;
      }
    },
    420000,
  );
