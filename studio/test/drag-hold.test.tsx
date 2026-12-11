// While a person drags a panel's edge, no cover or baked frame starts (ui/collapse.tsx holdWhile): in Safari the stage
// that draws them shares the page's thread, and a drag that stutters is felt at once. Let go, the work goes on.
// Needs the headless desktop (dragAndHold): nsh test test/drag-hold.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

test('background work asked for during a resize waits until the handle is let go', async () => {
  const app = await open('./drag-hold-entry.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    platform: 'macos',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.settings': ZH,
      'moga.launcher': 'off',
      'moga.onboarded': '1',
      'moga.setup': 'done',
      'moga.seen-version': '9.9.9',
    },
  });
  await app.setViewport(1440, 900);
  await app.waitFor('id:panel-chat', { timeout: 30000 });
  await app.wait(1200);

  await app.dragAndHold('label:调整面板宽度 >> nth=0', { x: 60, y: 0 });
  await app.keyboard.press('f8');
  await app.wait(1500);
  expect(app.shows('text:background ran')).toBe(false);

  await app.drop();
  await app.waitFor('text:background ran', { timeout: 3000 });
});
