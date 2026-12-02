// Pictures of the free layout mid-drag (where the panel would land, drawn as the room it would take) and after.
// The web target cannot hold a drag: dock-shot.tsx's keys hold one; the drops after are real.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });
import { dragTo, libraryBesideChat } from './place';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`free layout pictures (${colorScheme})`, async () => {
    const app = await open('./dock-shot.tsx', {
      locale: 'zh-CN',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH },
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.waitFor('id:panel-chat');
    // over the conversation's header: a tab there, a bar where it goes in
    await app.keyboard.press('f10');
    await app.waitFor('id:drop-bar', { timeout: 3000 });
    await app.screenshot(out(`tab-drop-${colorScheme}`));
    await app.keyboard.press('escape');
    // over the left of the preview: a column between
    await app.keyboard.press('f12');
    await app.waitFor('id:drop-left', { timeout: 3000 });
    await app.screenshot(out(`column-drop-${colorScheme}`));
    // over the top of the preview: above it
    await app.keyboard.press('f11');
    await app.waitFor('id:drop-top', { timeout: 3000 });
    await app.screenshot(out(`split-drop-${colorScheme}`));
    // at the window's right edge: a column of its own there
    await app.keyboard.press('f9');
    await app.waitFor('id:drop-window-right', { timeout: 3000 });
    await app.screenshot(out(`dock-drag-${colorScheme}`));
  }, 90000);

for (const colorScheme of ['light', 'dark'] as const)
  test(`free layout after the drops (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // the library from the rail: a tab beside the conversation's, in front
    await app.press('id:rail-library');
    await app.waitFor('id:panel-library');
    await app.wait(300);
    await app.screenshot(out(`tab-joined-${colorScheme}`));
    // its own column, between the conversation and the preview; then the preview to the far left
    await libraryBesideChat(app);
    const area = app.layout('id:layout')!;
    await dragTo(app, 'id:handle-preview', { x: area.x + 6, y: area.y + area.height / 2 });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    expect(app.layout('id:stage-frame')!.x).toBeLessThan(app.layout('id:panel-chat')!.x);
    await app.wait(500);
    await app.screenshot(out(`columns-${colorScheme}`));
  }, 90000);
