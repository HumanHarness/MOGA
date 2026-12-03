// Dragging a resize handle past where a part can shrink closes it: held at its smallest for a moment, the part is drawn
// going away and says so; let go then, its panels close, and the rail switch brings them back.
// dragAndHold needs the headless desktop: nsh test test/collapse.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a part dragged past its smallest size closes (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.onboarded': '1',
        'moga.setup': 'done',
        'moga.seen-version': '9.9.9',
      },
    });
    await app.waitFor('id:panel-chat', { timeout: 30000 });
    await app.wait(1200);
    expect(app.shows('id:panel-chat')).toBe(true);
    const chat = app.layout('id:panel-chat')!;

    // short of its smallest size: nothing closes
    await app.dragAndHold('label:调整面板宽度', { x: -(chat.width - 280) + 30, y: 0 });
    await app.wait(800);
    expect(app.shows('id:collapse-hint')).toBe(false);
    await app.drop();
    await app.wait(300);
    expect(app.shows('id:panel-chat')).toBe(true);

    // past it and held: the conversation is drawn going away; let go, it closes
    await app.dragAndHold('label:调整面板宽度', { x: -360, y: 0 });
    await app.waitFor('id:collapse-hint', { timeout: 3000 });
    expect(app.shows('text:松开，关闭对话')).toBe(true);
    await app.screenshot(out(`collapse-hint-${colorScheme}`));
    await app.drop();
    await app.wait(400);
    expect(app.shows('id:panel-chat')).toBe(false);
    expect(app.shows('id:collapse-hint')).toBe(false);
    await app.screenshot(out(`collapse-after-${colorScheme}`));

    // its switch brings it back
    await app.press('id:rail-chat');
    await app.waitFor('id:panel-chat');
  }, 90000);
