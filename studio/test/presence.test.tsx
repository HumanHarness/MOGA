// Pictures of who else is on the project (features/presence.tsx), light and dark: the stack in the preview's header and
// its list. nsh test --target web test/presence.test.tsx, against `moga serve` on the seeded demo (8790), with agents'
// presence files under out/presence/ and another window said with presence_set, kept fresh while it runs.
import { open, test } from 'nsh/test';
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
