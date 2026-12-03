// The Control Rail: the logo leads out of the project, Search sits down by Settings, and a switch pressed while its
// panel shows flashes the panel where it is instead of hiding it (it closes from its header's right-click menu, or the
// switch's, which opens it again).
import { expect, open, test } from 'nsh/test';
import { closePanel } from './place';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`rail: search at the bottom, a shown panel flashes (${colorScheme})`, async () => {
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
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.wait(1200);
    // Search is the last switch but Settings, under every panel's
    const search = app.layout('id:rail-search')!;
    expect(search.y).toBeGreaterThan(app.layout('id:rail-timeline')!.y);
    expect(search.y).toBeLessThan(app.layout('id:rail-settings')!.y);
    expect(app.shows('id:rail-home >> text:全部工程')).toBe(false);
    await app.screenshot(out(`rail-${colorScheme}`));

    // the conversation shows: its switch flashes it and it stays
    expect(app.shows('id:panel-chat')).toBe(true);
    await app.press('id:rail-chat');
    await app.wait(180);
    await app.screenshot(out(`rail-flash-${colorScheme}`));
    await app.wait(900);
    expect(app.shows('id:panel-chat')).toBe(true);
    // pressed again and again, it never hides
    await app.press('id:rail-chat');
    await app.press('id:rail-chat');
    await app.wait(300);
    expect(app.shows('id:panel-chat')).toBe(true);

    // closed from its header, the switch brings it back
    await closePanel(app, 'chat');
    expect(app.shows('id:panel-chat')).toBe(false);
    await app.press('id:rail-chat');
    await app.waitFor('id:panel-chat');

    // right-clicked, a switch closes its panel while it shows, and opens it while it does not
    await app.rightClick('id:rail-chat');
    await app.waitFor('id:rail-close-chat', { timeout: 3000 });
    await app.screenshot(out(`rail-menu-close-${colorScheme}`));
    await app.press('id:rail-close-chat');
    await app.wait(300);
    expect(app.shows('id:panel-chat')).toBe(false);
    await app.rightClick('id:rail-chat');
    await app.waitFor('id:rail-open-chat', { timeout: 3000 });
    await app.screenshot(out(`rail-menu-open-${colorScheme}`));
    await app.press('id:rail-open-chat');
    await app.waitFor('id:panel-chat');

    // hovered, the logo says it leads to every project
    await app.hover('id:rail-home');
    await app.waitFor('id:rail-home-hint', { timeout: 3000 });
    await app.wait(700);
    await app.screenshot(out(`rail-logo-hint-${colorScheme}`));
  }, 90000);
