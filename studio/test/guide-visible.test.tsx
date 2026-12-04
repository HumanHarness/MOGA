// The onboarding shows each step's target before it lights it: Settings is a screen over the panels, so a step that
// comes after it (by playing on, skipping, going back or the stepper) closes it first, and the lit place is the frame,
// on screen, not a frame hidden behind Settings.
// Against `moga serve` on its default port with the demo project (scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
type App = Awaited<ReturnType<typeof open>>;
type Box = { x: number; y: number; width: number; height: number };
const out = (name: string) => `../out/studio-nsh/${name}.png`;

/** The lit place lies on the frame (it is what the step points at), and Settings is not over it. */
async function litOnFrame(app: App) {
  await app.waitUntil(() => !app.shows('id:settings-close'), { timeout: 10000 });
  await app.waitFor('id:guide-spot', { timeout: 20000 });
  await app.waitUntil(
    () => {
      const s = app.layout('id:guide-spot') as Box | null;
      const f = app.layout('id:stage-frame') as Box | null;
      return !!s && !!f && s.x < f.x + f.width && f.x < s.x + s.width && s.y < f.y + f.height && f.y < s.y + s.height;
    },
    { timeout: 20000 },
  );
  expect(app.shows('id:settings-close')).toBe(false);
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`onboarding: a step after Settings shows its target (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    // the onboarding from Settings, in this project
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-screen');
    await app.press('id:settings-nav-general');
    await app.press('id:settings-guide');
    await app.press('id:guide-start-here');
    await app.waitFor('id:guide-stepper', { timeout: 10000 });

    // Settings opened while a step plays, then the stepper jumps to the step that picks on the frame
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-close', { timeout: 5000 });
    await app.press('id:guide-step-pick');
    await litOnFrame(app);
    await app.screenshot(out(`guide-visible-jump-${colorScheme}`));

    // again from a later step, going back
    await app.press('id:guide-step-chat');
    await app.waitFor('id:guide-step-chat >> text:让 AI 来改', { timeout: 5000 });
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-close', { timeout: 5000 });
    await app.press('id:guide-step-pick');
    await litOnFrame(app);

    // Settings opened in the person's turn, then the step skipped: the next step's place is on screen too
    await app.waitFor('id:guide-replay', { timeout: 30000 });
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-close', { timeout: 5000 });
    await app.press('id:guide-next');
    await litOnFrame(app);
    await app.screenshot(out(`guide-visible-skip-${colorScheme}`));
    await app.press('id:guide-skip');
  }, 300000);
