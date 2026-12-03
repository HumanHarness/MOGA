// Tuning an agent's change before keeping it: the element looked at in 反馈与历史 lists the numbers the agent set,
// each on a line-handle slider and a number field (typed, or dragged across); the after side follows, and keeping it keeps the person's values and tells the agent.
// nsh test --target web test/tune.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts); it keeps a
// change, so seed again before each theme (--filter light, then --filter dark).
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
const LOGO = 'c:teaser/endcard/logo';
const SIZE = '/elements/endcard/elements/logo/props/fontSize';

for (const colorScheme of ['light', 'dark'] as const)
  test(`tune a change before keeping it (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.waitFor('id:history >> text:结尾 logo 放大到 260，看得清', { timeout: 15000 });
    // the logo's step, then the logo itself: its numbers on sliders under it
    await app.press('id:history >> text:结尾 logo 放大到 260，看得清');
    await app.waitFor(`id:review-unit-${LOGO}`, { timeout: 10000 });
    await app.press(`id:review-unit-${LOGO}`);
    await app.waitFor(`id:tune-${LOGO}`, { timeout: 5000 });
    expect(app.shows(`id:tune-reset-${SIZE}`)).toBe(false);
    // a little smaller: the value says the agent's and the person's, and the after side paints it
    await app.drag(`id:tune-slider-${SIZE}`, { x: -40 });
    await app.waitUntil(() => app.texts().some((t) => /^260 → \d+$/.test(t)), { timeout: 3000 });
    expect(app.shows(`id:tune-reset-${SIZE}`)).toBe(true);
    // the number beside the slider: dragged across, it steps; tapped, it takes a number typed in (260, a backspace and
    // a 5: 265), and the reset puts the agent's back
    await app.drag(`id:tune-field-${SIZE}`, { x: 30 });
    await app.press(`id:tune-reset-${SIZE}`);
    await app.press(`id:tune-field-${SIZE}`);
    await app.waitFor(`id:tune-field-${SIZE}-input`, { timeout: 3000 });
    await app.keyboard.press('backspace');
    await app.type(`id:tune-field-${SIZE}-input`, '5');
    await app.submit(`id:tune-field-${SIZE}-input`);
    await app.waitUntil(() => app.texts().includes('260 → 265'), { timeout: 3000 });
    await app.wait(1500);
    await app.screenshot(out(`tune-${colorScheme}`));
    // kept with the person's value, as a step of the person's own in the history; the logo's feedback tells the agent
    await app.press(`id:focus-accept-${LOGO}`);
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('微调 ')), { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`tune-kept-${colorScheme}`));
  }, 90000);
