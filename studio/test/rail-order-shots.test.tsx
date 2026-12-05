// Pictures of the rail's order, light and dark, on the web target (it cannot hold a drag, so rail-drag-shot.tsx's keys
// hold one): the rail as it starts, frames of the preview's switch carried up the rail with the bar showing where it goes
// in, the rail after, a switch's tooltip with its keys, its menu's moves, and the keys in Settings. nsh test --target web test/rail-order-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;
const rec = (scheme: string, k: number) => `../out/studio-nsh/rail-order-rec-${scheme}-${String(k).padStart(3, '0')}.png`;

type App = Awaited<ReturnType<typeof open>>;
const IDS = ['chat', 'library', 'history', 'exports', 'market', 'preview'];
const order = (app: App) => IDS.filter((id) => app.shows(`id:rail-${id}`)).sort((a, b) => app.layout(`id:rail-${a}`)!.y - app.layout(`id:rail-${b}`)!.y);

for (const colorScheme of ['light', 'dark'] as const)
  test(`rail order pictures (${colorScheme})`, async () => {
    const app = await open('./rail-drag-shot.tsx', {
      locale: 'en-US',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': JSON.stringify({ ui: 'en' }),
        'moga.launcher': 'off',
        'moga.onboarded': '1',
        'moga.setup': 'done',
        'moga.seen-version': '9.9.9',
      },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    // in a headless browser the page's first click only wakes it: spend it on the conversation's switch
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.wait(1200);
    const first = order(app);
    expect(first[first.length - 1]).toBe('preview');
    await app.screenshot(out(`rail-order-before-${colorScheme}`));

    // frames of a recording: the preview's switch picked up and carried up the rail, the bar moving between switches
    await app.keyboard.press('f6');
    await app.waitFor('id:drag-chip', { timeout: 3000 });
    for (let k = 0; k < 12; k++) {
      await app.wait(120);
      await app.screenshot(rec(colorScheme, k));
      await app.keyboard.press('f8');
    }
    await app.waitFor('id:drop-rail');
    await app.keyboard.press('f7');
    await app.wait(400);
    await app.screenshot(rec(colorScheme, 12));
    expect(order(app).indexOf('preview')).toBeLessThan(first.indexOf('preview'));
    await app.screenshot(out(`rail-order-after-${colorScheme}`));

    // hovered, a switch says its keys
    await app.hover('id:rail-library');
    await app.waitFor('id:rail-tip-library', { timeout: 3000 });
    expect(app.shows(`id:rail-tip-library >> text:Library · Ctrl+Shift+${order(app).indexOf('library') + 1}`)).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`rail-order-tooltip-${colorScheme}`));

    // in a browser Ctrl/⌘ and a number stay the browser's (its tabs); Ctrl+Shift and a number press the switch at that spot
    const ex = order(app).indexOf('exports') + 1;
    expect(app.shows('id:panel-exports')).toBe(false);
    await app.keyboard.press(`mod+${ex}`);
    await app.wait(400);
    expect(app.shows('id:panel-exports')).toBe(false);
    await app.keyboard.press(`ctrl+shift+${ex}`);
    await app.waitFor('id:panel-exports', { timeout: 3000 });

    // its menu moves it a spot up or down
    await app.rightClick('id:rail-library');
    await app.waitFor('id:rail-move-down-library', { timeout: 3000 });
    await app.screenshot(out(`rail-order-menu-${colorScheme}`));
    const at = order(app).indexOf('library');
    await app.press('id:rail-move-down-library');
    await app.wait(300);
    expect(order(app).indexOf('library')).toBe(at + 1);

    // Settings › Shortcuts lists the nine, each changeable
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-keys');
    await app.waitFor('id:key-rail-1', { timeout: 3000 });
    await app.scroll('id:key-rail-1', 1200);
    await app.wait(400);
    await app.screenshot(out(`rail-order-keys-${colorScheme}`));
  }, 90000);
