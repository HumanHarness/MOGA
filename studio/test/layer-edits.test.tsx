// Headless NSH web target. Serve a project with engine/fixture/source/layers.tsx as compositions/layers.tsx.
import { expect, open, test } from 'nsh/test';

for (const colorScheme of ['light', 'dark'] as const)
  test(`layer shortcuts, editing focus and undo (${colorScheme})`, async () => {
    const app = await open('./tsx-nodes-entry.tsx', {
      width: 1600,
      height: 1000,
      locale: 'en-US',
      colorScheme,
      network: 'live',
      storage: {
        'moga.server': process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790',
        'moga.ask-analytics': 'off',
        'moga.settings': JSON.stringify({ ui: 'en' }),
        'moga.launcher': 'off',
      },
    });
    const title = 'id:timeline-clip-title',
      copy = title + '-2';
    const shot = (step: string) => app.screenshot(`../out/studio-nsh/layers-${step}-${colorScheme}.png`);
    const press = (key: string) => app.keyboard.press(key);
    const pick = () => app.drag(title, { x: 0, y: 0 });
    const gone = (id: string) => app.waitUntil(() => !app.shows(id), { timeout: 10000 });
    const present = (id: string) => app.waitFor(id, { timeout: 10000 });
    await app.waitFor('id:rail-timeline', { timeout: 30000 });
    await press('f6');
    await present('id:tsx-phase-ready');
    await app.press('id:rail-timeline');
    await present(title);
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    await app.wait(600);
    const whole = app.layout(title)!;
    const ruler = app.layout('id:timeline-ruler')!;
    await app.drag('id:timeline-ruler', { x: whole.x + whole.width / 2 - ruler.x - ruler.width / 2 });
    await pick();
    await app.wait(400);
    await press('mod+shift+d');
    await app.wait(1200);
    await shot('split');
    await present(copy);
    const a = app.layout(title)!,
      b = app.layout(copy)!;
    expect(b.y).toBeLessThan(a.y);
    expect(Math.abs(a.x + a.width - b.x)).toBeLessThan(2);
    expect(Math.abs(b.x + b.width - whole.x - whole.width)).toBeLessThan(2);
    await press('mod+z');
    await gone(copy);
    await pick();
    await press('mod+c');
    await press('mod+v');
    await present(copy);
    await shot('copy');
    await press('mod+z');
    await gone(copy);
    await pick();
    await press('mod+c');
    await press('delete');
    await gone(title);
    await press('mod+v');
    await present(title);
    expect(Math.abs(app.layout(title)!.x - b.x)).toBeLessThan(2);
    await press('mod+z');
    await gone(title);
    await press('mod+z');
    await present(title);
    await pick();
    await press('mod+x');
    await gone(title);
    await shot('cut');
    await press('mod+v');
    await present(title);
    expect(Math.abs(app.layout(title)!.x - b.x)).toBeLessThan(2);
    await shot('paste');
    await press('mod+z');
    await gone(title);
    await press('mod+z');
    await present(title);
    await pick();
    await press('mod+k');
    await app.type('id:palette-input', 'layers');
    for (const key of ['backspace', 'delete', 'mod+x', 'mod+c', 'mod+v', 'mod+shift+d']) await press(key);
    await press('escape');
    await app.wait(500);
    expect(app.shows(title)).toBe(true);
    expect(app.shows(copy)).toBe(false);
    for (const key of ['delete', 'backspace']) {
      await pick();
      await press(key);
      await gone(title);
      await press('mod+z');
      await present(title);
    }
  }, 120000);
