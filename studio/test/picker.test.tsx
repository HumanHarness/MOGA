// The @ and / lists: what is on screen at the playhead comes first, the best match is highlighted as one types, the
// arrows move it, and Enter takes it.
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`@ and / pickers by keyboard (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { width: 1440, height: 900, colorScheme, network: 'live' });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.type('id:clock', '6.2');
    await app.submit('id:clock');
    await app.waitFor('id:composer');
    // @ alone: the frame, its scene and what is in it, first
    await app.type('id:composer', '@');
    await app.waitFor('id:option-now:frame', { timeout: 5000 });
    expect(app.shows('id:option-now:scene:action')).toBe(true);
    await app.screenshot(out(`picker-now-${colorScheme}`));
    // down then Enter takes the scene
    await app.keyboard.press('down');
    await app.keyboard.press('enter');
    await app.waitUntil(() => app.value('id:composer')!.startsWith('@action '), { timeout: 3000 });
    expect(app.shows('id:suggestions')).toBe(false);
    // typing narrows it, the best match is highlighted, Enter takes it
    await app.type('id:composer', '@botC');
    await app.waitFor('id:option-asset:botCard', { timeout: 5000 });
    await app.wait(300);
    await app.screenshot(out(`picker-match-${colorScheme}`));
    await app.keyboard.press('enter');
    await app.waitUntil(() => app.value('id:composer')!.includes('@botCard '), { timeout: 3000 });
    // / for a skill, by keys too
    await app.clear('id:composer');
    await app.type('id:composer', '/');
    await app.waitFor('id:suggestions', { timeout: 5000 });
    await app.keyboard.press('enter');
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('/') && t.length > 1) && !app.shows('id:suggestions'), { timeout: 3000 });
    await app.screenshot(out(`picker-skill-${colorScheme}`));
  }, 90000);
