// The @ and / lists: what is on screen at the playhead comes first, the best match is highlighted as one types, the
// arrows move it, and a pick leaves a chip where the query was (Enter taking it is the desktop's: composer-drop.test.tsx).
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`@ and / pickers by keyboard (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.clear('id:clock');
    await app.type('id:clock', '6.2');
    await app.submit('id:clock');
    await app.waitFor('id:composer');
    // @ alone: the frame and what is on it, first
    await app.type('id:composer', '@');
    await app.waitFor('id:option-now:frame', { timeout: 5000 });
    expect(app.shows('id:option-now:layer:action')).toBe(true);
    await app.screenshot(out(`picker-now-${colorScheme}`));
    // the element, picked: a chip in place of the @
    await app.press('id:option-now:layer:action');
    await app.waitFor('id:composer >> label:引用 action', { timeout: 3000 });
    expect(app.shows('id:suggestions')).toBe(false);
    // typing narrows it, the best match is highlighted, Enter takes it
    await app.type('id:composer', '@aurora');
    await app.waitFor('id:suggestions >> text:aurora.webp', { timeout: 5000 });
    await app.wait(300);
    await app.screenshot(out(`picker-match-${colorScheme}`));
    await app.press('id:suggestions >> text:aurora.webp');
    await app.waitFor('id:composer >> label:引用 aurora.webp', { timeout: 3000 });
    // / for a skill
    await app.type('id:composer', ' /');
    await app.waitFor('id:suggestions', { timeout: 5000 });
    await app.press(`id:suggestions >> text:${app.texts().find((t) => t.startsWith('/') && t.length > 1)}`);
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('/') && t.length > 1) && !app.shows('id:suggestions'), { timeout: 3000 });
    await app.screenshot(out(`picker-skill-${colorScheme}`));
  }, 90000);
