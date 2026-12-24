// The onboarding shows each step's target before it lights it: Settings is a screen over the panels, so a step that
// comes after it (by skipping, going back or the stepper) closes it first, and the lit place is on screen, not hidden
// behind Settings.
// Against `moga serve` on its default port with the demo project (scripts/studio-seed.ts).
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
type App = Awaited<ReturnType<typeof open>>;
type Box = { x: number; y: number; width: number; height: number };
const out = (name: string) => `../out/studio-nsh/${name}.png`;

/** The lit place lies on `id` (what the step points at), and Settings is not over it. */
async function litOn(app: App, id: string) {
  await app.waitUntil(() => !app.shows('id:settings-close'), { timeout: 10000 });
  await app.waitFor('id:guide-spot', { timeout: 30000 });
  await app.waitUntil(
    () => {
      const s = app.layout('id:guide-spot') as Box | null;
      const f = app.layout(`id:${id}`) as Box | null;
      return !!s && !!f && s.x < f.x + f.width && f.x < s.x + s.width && s.y < f.y + f.height && f.y < s.y + s.height;
    },
    { timeout: 30000 },
  );
  expect(app.shows('id:settings-close')).toBe(false);
}
/** Settings opened by hand in the person's turn (no beat is about to start, so nothing closes it first). */
async function settingsInTurn(app: App) {
  await app.waitFor('id:guide-replay', { timeout: 60000 });
  await app.press('id:rail-settings');
  await app.waitFor('id:settings-close', { timeout: 5000 });
}

for (const colorScheme of THEMES)
  test(`onboarding: a step after Settings shows its target (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      storage: { 'moga.settings': ZH },
      width: 1440,
      height: 900,
      colorScheme,
    });
    await app.staged({ timeout: 30000 });
    // the onboarding from Settings, in this project
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-screen');
    await app.press('id:settings-nav-general');
    await app.press('id:settings-guide');
    await app.press('id:guide-start-here');
    await app.waitFor('id:guide-stepper', { timeout: 10000 });

    // Settings opened in the preview tabs' turn, then the stepper jumps ahead to the step that picks on the frame
    await app.press('id:guide-step-tabs');
    await settingsInTurn(app);
    await app.press('id:guide-step-pick');
    await litOn(app, 'stage-frame');
    // the film that was open, in the tab it was open in, not in a second one of the kind a JSON composition has (#2695)
    expect(app.shows('id:tab-tsx-compositions/cut.tsx')).toBe(true);
    expect(app.shows('id:tab-composition-cut')).toBe(false);
    await app.screenshot(out(`guide-visible-jump-${colorScheme}`));

    // going back: Settings opened in a later step's turn, then the stepper goes back to picking
    await app.press('id:guide-step-time');
    await app.waitFor('id:guide-step-time >> text:移动时间', { timeout: 5000 });
    await settingsInTurn(app);
    await app.press('id:guide-step-pick');
    await litOn(app, 'stage-frame');

    // Settings opened in the person's turn, then the step skipped: the next step's place (the play bar) is on screen
    await settingsInTurn(app);
    await app.press('id:guide-next');
    await litOn(app, 'playbar');
    await app.screenshot(out(`guide-visible-skip-${colorScheme}`));
    await app.press('id:guide-skip');
  }, 300000);
