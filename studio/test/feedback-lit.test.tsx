// The feedback bar lights what a piece of feedback is about (docs/decisions/feedback.md §10, F6): feedback written on a
// clip picked on the timeline; pointing at it on the feedback bar fills its element on the frame and its stretch on the
// ruler, never an outline; its card names the clip on a chip, and a press on that chip picks the clip again.
// nsh test --target web test/feedback-lit.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { said } from './said';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`pointing at feedback lights what it is about; its card names it (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-intro', { timeout: 10000 });
    const ruler = app.layout('id:timeline-ruler')!;
    await app.drag('id:timeline-ruler', { x: -ruler.width * 0.4 });
    const text = `开场这段再干脆一点 ${colorScheme} ${Date.now() % 100000}`;
    // the clip picked, 批注, words sent: feedback about intro
    await app.drag('id:timeline-clip-intro', { x: 0, y: 0 });
    await app.waitFor('id:pick-toolbar', { timeout: 5000 });
    await app.press('id:pick-comment');
    await app.waitFor('id:toolbar-draft', { timeout: 5000 });
    await app.type('id:toolbar-draft', text);
    await app.press('id:toolbar-send');
    await app.waitUntil(() => !app.shows('id:toolbar-draft') || app.value('id:toolbar-draft') === '', { timeout: 5000 });
    await app.keyboard.press('escape');
    await app.keyboard.press('escape');
    // its dot, or its row in the chip of what was said there before (a run before this one)
    const tick = await said(app, text, 10000);
    // pointed at: its stretch on the ruler and its element on the frame, filled
    await app.hover(tick);
    await app.waitFor('id:timeline-ruler-lit', { timeout: 3000 });
    await app.waitFor('id:lit-box-intro', { timeout: 5000 });
    await app.wait(300);
    await app.screenshot(out(`feedback-lit-${colorScheme}`));
    // pressed: its card, with a chip for intro
    await app.press(tick);
    await app.waitFor('id:said-card >> id:said-targets', { timeout: 5000 });
    expect(app.shows('id:said-targets >> text:intro')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`feedback-card-targets-${colorScheme}`));
    // the chip picks intro again
    await app.press('id:said-targets >> text:intro');
    await app.waitFor('id:pick-toolbar', { timeout: 5000 });
    await app.press('id:said-close');
    await app.keyboard.press('escape');
  }, 90000);
