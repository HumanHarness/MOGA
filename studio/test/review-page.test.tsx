// The page an agent outside MOGA hands over (by=agent, core/place-link.ts) is for looking at the film and commenting on
// it, whatever this browser chose before: the preview alone with the rail at its right, 批注 without the conversation,
// opened between the two. The rail's blank space moves it, and none of it touches the Studio's own layout. From the
// preview's header the film takes the whole window, and Escape brings back what was there.
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const out = (name: string) => `../out/studio-nsh/${name}.png`;
const USED = { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.chat-agent-choice': 'builtin' };

for (const colorScheme of THEMES)
  test(`a page from an outside agent: the film, 批注 and the rail at the right (${colorScheme})`, async () => {
    const app = await open('./review-entry.tsx', { locale: 'zh-CN', storage: USED, width: 1180, height: 820, colorScheme });
    await app.staged({ timeout: 30000 });
    const x = (sel: string) => app.layout(sel)!.x;
    expect(app.shows('id:panel-chat')).toBe(false);
    expect(x('id:rail')).toBeGreaterThan(x('id:panel-preview'));
    expect(app.shows('id:rail-market')).toBe(false);
    for (let s = 0; s < 3; s++) await app.keyboard.press('shift+right');
    await app.screenshot(out(`review-page-${colorScheme}`));

    await app.press('id:rail-chat');
    await app.waitFor('id:panel-chat');
    expect(app.shows('id:chat-pane')).toBe(false);
    expect(x('id:panel-chat')).toBeGreaterThan(x('id:panel-preview'));
    expect(x('id:rail')).toBeGreaterThan(x('id:panel-chat'));
    await app.screenshot(out(`review-page-notes-${colorScheme}`));

    await app.choose('id:rail-blank', '把控制栏移到左侧');
    await app.waitUntil(() => x('id:rail') < x('id:panel-preview'), { timeout: 5000 });
    await app.choose('id:rail-blank', '把控制栏移到右侧');
    await app.waitUntil(() => x('id:rail') > x('id:panel-preview'), { timeout: 5000 });
  }, 90000);

for (const colorScheme of THEMES)
  test(`the film over the whole window, and back (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', storage: USED, width: 1440, height: 900, colorScheme });
    await app.staged({ timeout: 30000 });
    for (let s = 0; s < 3; s++) await app.keyboard.press('shift+right');
    const before = app.layout('id:panel-preview')!;
    await app.press('id:preview-full');
    await app.waitFor('id:full-strip');
    // the window is the whole screen now, and the picture's room is all of it
    await app.waitUntil(() => app.layout('id:stage-canvas')!.height === app.layout('id:layout')!.height, { timeout: 5000 });
    expect(app.layout('id:stage-canvas')!.width).toBeGreaterThan(app.layout('id:layout')!.width - 4);
    expect(app.shows('id:rail')).toBe(false);
    await app.screenshot(out(`preview-full-${colorScheme}`));
    // a press on the picture plays; with the pointer still, the strip goes
    await app.press('id:full-picture');
    await app.waitUntil(() => !app.shows('id:full-strip'), { timeout: 8000 });
    await app.press('id:full-picture');
    await app.waitFor('id:full-strip');
    await app.keyboard.press('escape');
    await app.waitFor('id:rail');
    await app.waitUntil(() => app.layout('id:panel-preview')!.width === before.width, { timeout: 5000 });
    expect(app.shows('id:panel-chat')).toBe(true);
  }, 90000);
