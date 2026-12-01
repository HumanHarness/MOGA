// Panels move by their header: drag a panel's icon and title to another side of the preview, press it to hide the panel.
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`move and hide panels by their header (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { width: 1440, height: 900, colorScheme, network: 'live' });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.press('id:rail-library');
    await app.waitFor('id:panel-library');
    // the library to the right of the preview, beside the conversation's column
    await app.drag('id:handle-library', { x: 1100, y: 0 });
    await app.wait(500);
    await app.press('id:rail-chat');
    await app.waitFor('id:panel-chat');
    await app.wait(500);
    expect(app.layout('id:panel-library')!.x).toBeGreaterThan(900);
    expect(app.layout('id:panel-chat')!.x).toBeLessThan(200);
    await app.screenshot(out(`layout-right-${colorScheme}`));
    // a press on the header hides it; the rail brings it back where it was
    await app.press('id:handle-library');
    await app.wait(300);
    expect(app.shows('id:panel-library')).toBe(false);
    await app.press('id:rail-library');
    await app.waitFor('id:panel-library');
    expect(app.layout('id:panel-library')!.x).toBeGreaterThan(900);
    // and back to the left
    await app.drag('id:handle-library', { x: -1100, y: 0 });
    await app.wait(500);
    expect(app.layout('id:panel-library')!.x).toBeLessThan(600);
    // the preview is a panel too: put away, the timeline has the whole height; back, it is above again
    const before = app.layout('id:timeline')!.height;
    await app.press('id:rail-preview');
    await app.wait(500);
    expect(app.shows('id:stage')).toBe(false);
    expect(app.layout('id:timeline')!.height).toBeGreaterThan(before + 200);
    await app.screenshot(out(`layout-no-preview-${colorScheme}`));
    await app.press('id:rail-preview');
    await app.waitFor('id:stage');
  }, 90000);
