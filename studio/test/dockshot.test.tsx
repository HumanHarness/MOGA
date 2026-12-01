// Pictures of a panel mid-drag (the drop indicator), and of the Studio with the preview put away from its own header.
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`drop indicator pictures (${colorScheme})`, async () => {
    const app = await open('./dock-shot.tsx', { width: 1440, height: 900, colorScheme, network: 'live' });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.press('id:rail-library');
    await app.waitFor('id:panel-library');
    await app.keyboard.press('f9');
    await app.waitFor('id:drop-right >> text:松开，素材放在右边', { timeout: 3000 });
    expect(app.shows('id:drag-chip')).toBe(true);
    await app.screenshot(out(`dock-drag-${colorScheme}`));
  }, 90000);

for (const colorScheme of ['light', 'dark'] as const)
  test(`tab pictures (${colorScheme})`, async () => {
    const app = await open('./dock-shot.tsx', { width: 1440, height: 900, colorScheme, network: 'live' });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.waitFor('id:panel-chat');
    await app.keyboard.press('f10');
    await app.waitFor('id:drop-tab', { timeout: 3000 });
    await app.screenshot(out(`tab-drop-${colorScheme}`));
    // dropped for real: the conversation and the library as tabs of one place
    await app.press('id:rail-library');
    await app.press('id:pin-library');
    await app.press('id:rail-chat');
    await app.waitFor('id:panel-chat');
    const from = app.layout('id:handle-library')!,
      to = app.layout('id:header-chat')!;
    await app.drag('id:handle-library', { x: to.x + to.width / 2 - (from.x + from.width / 2), y: to.y + to.height / 2 - (from.y + from.height / 2) });
    await app.waitFor('id:panel-library', { timeout: 3000 });
    expect(app.shows('id:handle-chat')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`tab-joined-${colorScheme}`));
    // apart again for the next run
    await app.drag('id:handle-library', { x: 1100, y: 0 });
    await app.wait(300);
    await app.drag('id:handle-library', { x: -1100, y: 0 });
  }, 90000);

for (const colorScheme of ['light', 'dark'] as const)
  test(`split pictures (${colorScheme})`, async () => {
    const app = await open('./dock-shot.tsx', { width: 1440, height: 900, colorScheme, network: 'live' });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.waitFor('id:panel-chat');
    await app.keyboard.press('f11');
    await app.waitFor('id:drop-above', { timeout: 3000 });
    await app.screenshot(out(`split-drop-${colorScheme}`));
    // dropped for real, off the rail: the library above the conversation
    const from = app.layout('id:rail-library')!,
      chat = app.layout('id:panel-chat')!;
    await app.drag('id:rail-library', { x: chat.x + chat.width / 2 - (from.x + from.width / 2), y: chat.y + chat.height * 0.3 - (from.y + from.height / 2) });
    await app.waitFor('id:panel-library', { timeout: 3000 });
    expect(app.layout('id:panel-library')!.y).toBeLessThan(app.layout('id:panel-chat')!.y);
    await app.wait(300);
    await app.screenshot(out(`split-done-${colorScheme}`));
    await app.drag('id:handle-library', { x: 1100, y: 0 });
    await app.wait(300);
    await app.drag('id:handle-library', { x: -1100, y: 0 });
  }, 90000);
