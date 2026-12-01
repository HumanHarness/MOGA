// Scoring a mark on the library's dimensions, and saying it with feedback said before (picked, not retyped).
// nsh test --target web test/rating.test.tsx (against the demo project: node scripts/studio-seed.ts)
import { open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`score a mark and reuse a phrase (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { width: 1440, height: 900, colorScheme, network: 'live' });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.press('id:circle');
    await app.drag('id:circle-area', { x: 260, y: 140 });
    await app.wait(600);
    await app.press('id:card-bad');
    await app.type('id:feedback-draft', '简陋');
    await app.waitFor('id:phrase-画面太简陋', { timeout: 5000 });
    await app.press('id:phrase-画面太简陋');
    await app.press('id:score-可读性-2');
    await app.press('id:score-节奏-3');
    await app.wait(500);
    await app.screenshot(out(`rating-${colorScheme}`));
    await app.press('id:feedback-submit');
    await app.wait(1500);
    // the phrase is offered again on the next mark (linked, not copied)
    await app.press('id:circle');
    await app.drag('id:circle-area', { x: 200, y: 100 });
    await app.wait(400);
    await app.press('id:card-bad');
    await app.waitFor('id:phrase-画面太简陋', { timeout: 5000 });
    await app.press('label:取消选中');
    await app.press('id:rail-settings');
    await app.waitFor('id:dimension-可读性', { timeout: 5000 });
    await app.wait(500);
    await app.screenshot(out(`dimensions-${colorScheme}`));
    await app.press('id:rail-settings');
  }, 90000);
