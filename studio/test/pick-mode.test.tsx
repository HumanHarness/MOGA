// The preview's two ways to pick, in its header: 点击追加 (the default) adds each element clicked on the frame;
// 点击只选一个 picks the one clicked alone (Shift or ⌘/Ctrl held adds it, which this cannot test: keys are held only
// headless, where there is no stage). Against a running `moga serve` (port 8790) on the demo project
// (node scripts/studio-seed.ts --nested). nsh test --target web test/pick-mode.test.tsx; pictures in out/pick-mode/.
import { expect, open, test, type App } from 'nsh/test';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/pick-mode/${name}.png`;
const launch = (colorScheme: 'light' | 'dark') =>
  open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ width: 240 }) },
  });
async function goTo(app: App, t: string) {
  await app.clear('id:clock');
  await app.type('id:clock', t);
  await app.submit('id:clock');
  await app.wait(600);
}
async function openTeaser(app: App) {
  await app.waitFor('id:stage-ready', { timeout: 20000 });
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', 'teaser');
  await app.waitFor('id:palette-row-composition:teaser', { timeout: 5000 });
  await app.press('id:palette-row-composition:teaser');
  await app.waitFor('id:tab-composition-teaser', { timeout: 5000 });
  await app.waitFor('id:stage-ready', { timeout: 20000 });
  await app.wait(2000);
}
/** A click on the middle of the frame. */
async function clickMiddle(app: App) {
  await app.drag('id:inspector', { x: 0, y: 0 });
  // past a double click's half second
  await app.wait(700);
  // the picked chips are in the words 批注 opens on the pick
  await openWords(app).catch(() => {});
}

/** The shift+right steps the playhead a second (the selection toolbar covers the clock once something is picked). */
async function step(app: App, seconds: number) {
  const key = seconds > 0 ? 'shift+right' : 'shift+left';
  for (let i = 0; i < Math.abs(seconds); i++) await app.keyboard.press(key);
  await app.wait(600);
}
const chosen = (app: App, id: string) => app.shows(`id:toolbar-selected-${id}`);

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the frame picks by the switch in the preview header (${colorScheme})`, async () => {
    const app = await launch(colorScheme);
    await openTeaser(app);
    await goTo(app, '1');
    await app.screenshot(out(`switch-add-${colorScheme}`));
    // 点击追加: at 1 s the headline, at 4 s card2, both picked
    await clickMiddle(app);
    await openWords(app);
    await app.waitUntil(() => chosen(app, 'headline'), { timeout: 5000 });
    await step(app, 3);
    await clickMiddle(app);
    await app.waitUntil(() => chosen(app, 'card2'), { timeout: 5000 });
    expect(chosen(app, 'headline')).toBe(true);
    await app.screenshot(out(`add-${colorScheme}`));
    await app.keyboard.press('escape');
    await app.wait(300);

    // 点击只选一个: card2 alone, then the headline alone
    await app.press('id:pick-mode-one');
    await app.wait(300);
    await app.screenshot(out(`switch-one-${colorScheme}`));
    await clickMiddle(app);
    await app.waitUntil(() => chosen(app, 'card2'), { timeout: 5000 });
    await step(app, -3);
    await clickMiddle(app);
    await app.waitUntil(() => chosen(app, 'headline') && !chosen(app, 'card2'), { timeout: 5000 });
    await app.screenshot(out(`one-${colorScheme}`));
  }, 120000);
}
