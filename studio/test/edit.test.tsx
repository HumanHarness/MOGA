// Editing a kept change from the history: an element the agent changed, still in the project, opens the same knobs as a
// pending change, every keyframe split into its own group, and confirming appends a human step on top instead of
// rewriting the agent's. The panel can also show only what waits for a decision.
// nsh test --target web test/edit.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const STEP = '换成实拍素材、纹理和光效，镜头慢推';
const INTRO = 'c:teaser/intro';
const KICKER = 'c:teaser/intro/kicker';
const HEADLINE = 'c:teaser/intro/headline';
const SIZE = '/elements/intro/elements/headline/props/fontSize';
const COLOR = '/elements/intro/elements/headline/props/color';

for (const colorScheme of ['light', 'dark'] as const) {
  test(`edit a kept change and append a step (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.wait(3000);
    await app.press('id:rail-history');
    await app.waitFor('id:history', { timeout: 10000 });
    await app.screenshot(out(`edit-history-${colorScheme}`));
    // only what waits for a decision, then everything again
    await app.press('id:history-only-waiting');
    await app.wait(800);
    await app.screenshot(out(`edit-only-waiting-${colorScheme}`));
    await app.press('id:history-only-waiting');
    await app.press(`text:${STEP}`);
    await app.waitFor(`id:version-unit-${INTRO}`, { timeout: 10000 });
    // the camera: each keyframe its own group, its time, length and values as fields
    await app.hover(`id:version-unit-${INTRO}`);
    await app.press(`id:edit-unit-${INTRO}`);
    await app.waitFor(`id:edit-${INTRO}`, { timeout: 10000 });
    await app.scroll('id:history', 300);
    await app.wait(1500);
    await app.screenshot(out(`edit-keyframes-${colorScheme}`));
    await app.press(`id:edit-cancel-${INTRO}`);
    // the kicker: a place pair and a colour token
    await app.hover(`id:version-unit-${KICKER}`);
    await app.press(`id:edit-unit-${KICKER}`);
    await app.waitFor(`id:edit-${KICKER}`, { timeout: 10000 });
    await app.wait(1000);
    await app.screenshot(out(`edit-place-${colorScheme}`));
    await app.press(`id:edit-cancel-${KICKER}`);
    // the headline: a size, a font and its weight, a colour; one value changed, then confirmed
    await app.hover(`id:version-unit-${HEADLINE}`);
    await app.press(`id:edit-unit-${HEADLINE}`);
    await app.waitFor(`id:edit-${HEADLINE}`, { timeout: 10000 });
    await app.wait(1000);
    // the size dragged up and kept
    await app.drag(`id:tune-field-${SIZE}`, { x: 30 });
    await app.waitFor(`id:tune-reset-${SIZE}`, { timeout: 3000 });
    await app.screenshot(out(`edit-text-${colorScheme}`));
    // the colour is a token: a menu of the roles by name, each with its swatch
    await app.press(`id:tune-choice-${COLOR}`);
    await app.wait(600);
    await app.screenshot(out(`edit-colors-${colorScheme}`));
    await app.press('text:主色');
    await app.waitFor(`id:tune-reset-${COLOR}`, { timeout: 3000 });
    await app.press(`id:edit-confirm-${HEADLINE}`);
    // the human's step lands on top of the history; the agent's stays as it was
    await app.scroll('id:history', -3000);
    await app.waitFor('text:接着改 intro › headline', { timeout: 10000 });
    await app.wait(1000);
    await app.screenshot(out(`edit-appended-${colorScheme}`));
  }, 120000);
}
