// Pictures of who else is on the project (features/presence.tsx), light and dark: the stack in the preview's header and
// its list. nsh test --target web test/presence.test.tsx, against `moga serve` on the seeded demo (8790), with agents'
// presence files under out/presence/ and another window said with presence_set, kept fresh while it runs.
import { expect, open, test } from 'nsh/test';
import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN' });
for (const colorScheme of ['light', 'dark'] as const) {
  test(`presence ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.waitFor('id:presence-stack', { timeout: 8000 });
    await app.wait(800);
    await app.screenshot(`../out/pr/presence-stack-${colorScheme}.png`);
    await app.press('id:presence-stack');
    await app.waitFor('id:presence-list', { timeout: 5000 });
    await app.wait(500);
    await app.screenshot(`../out/pr/presence-list-${colorScheme}.png`);
  });
}
// alone on the project: the header is as it was, nothing added
for (const colorScheme of ['light', 'dark'] as const) {
  test(`alone ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.wait(1500);
    await app.screenshot(`../out/pr/presence-alone-${colorScheme}.png`);
  });
}
// where they are: their picks outlined in their colour on the frame, their playheads on the bar
for (const colorScheme of ['light', 'dark'] as const) {
  test(`where ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.waitFor('id:presence-outline', { timeout: 10000 });
    await app.waitFor('id:presence-playhead', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(`../out/pr/presence-where-${colorScheme}.png`);
  });
}
// in the lists: faces on the row of the group holding the elements they picked (在改 while one edits), and on the
// tabs of compositions they have in front
for (const colorScheme of ['light', 'dark'] as const) {
  test(`lists ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.waitFor('id:element-presence-intro-editing', { timeout: 10000 });
    await app.waitFor('id:tab-presence-teaser', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(`../out/pr/presence-lists-${colorScheme}.png`);
  });
}
// following someone from the list: the preview goes where they are (小林: rec picked, stopped at 3.2 s), and the
// header says whom it follows until its ✕
for (const colorScheme of ['light', 'dark'] as const) {
  test(`follow ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.waitFor('id:presence-stack', { timeout: 8000 });
    await app.press('id:presence-stack');
    await app.waitFor('id:presence-follow-window-lin', { timeout: 5000 });
    await app.wait(300);
    await app.screenshot(`../out/pr/presence-follow-list-${colorScheme}.png`);
    await app.press('id:presence-follow-window-lin');
    await app.waitFor('id:follow-chip', { timeout: 5000 });
    await openWords(app, 8000);
    await app.waitFor('id:selection-toolbar', { timeout: 8000 });
    await app.waitFor('text:0:03.20', { timeout: 8000 });
    await app.wait(800);
    await app.screenshot(`../out/pr/presence-follow-${colorScheme}.png`);
    // the person takes over (play): paused, and the chip says so
    await app.press('id:play');
    await app.waitFor('id:follow-resume', { timeout: 5000 });
    await app.press('id:play');
    await app.wait(500);
    await app.screenshot(`../out/pr/presence-follow-paused-${colorScheme}.png`);
  });
}
// what just changed: an outside agent's version lands (run by /tmp/shot-changed.sh as Claude Code through moga mcp, a
// few seconds after the window opens): its elements outlined in its colour with who and what, gone after a moment
for (const colorScheme of ['light', 'dark'] as const) {
  test(`changed ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      // a picture waits for animations to end: with less motion the mark does not fade, and goes as it is let go
      reducedMotion: true,
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.waitFor('id:changed-tab', { timeout: 40000 });
    await app.waitFor('text:Claude Code · 标题和副标题加粗', { timeout: 3000 });
    await app.screenshot(`../out/pr/presence-changed-${colorScheme}.png`);
    await app.wait(4500);
    expect(app.shows('id:changed-tab')).toBe(false);
  });
}
// who is on the project on its other devices (live sync, ops/presence-live.ts): on the list with their device's name, and
// outlined on the frame as anyone here is. Run against a `moga serve` that heard two other devices' lists.
for (const colorScheme of ['light', 'dark'] as const) {
  test(`devices ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.waitFor('id:presence-stack', { timeout: 8000 });
    await app.press('id:presence-stack');
    await app.waitFor('id:presence-list', { timeout: 5000 });
    expect(app.texts().some((t) => t.startsWith('MacBook Air · '))).toBe(true);
    await app.wait(500);
    await app.screenshot(`../out/pr/presence-devices-${colorScheme}.png`);
  });
}
