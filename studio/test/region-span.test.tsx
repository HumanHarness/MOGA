// A region circled on the frame and stretched over time: what is in it on any frame of the stretch goes with it, the
// region stays drawn while the playhead is inside the stretch, and on the frame shown what is in it now is outlined.
// nsh test --target web test/region-span.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a circled region stretched over time takes in every element it covers (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // a pick no longer opens the 反馈与历史 panel: the card is in it
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.clear('id:clock');
    await app.type('id:clock', '0.6');
    await app.submit('id:clock');
    await app.wait(300);
    await app.drag('id:inspector', { x: 160, y: 90 });
    await app.waitFor('id:card-range', { timeout: 5000 });
    await app.wait(500);
    // at the start, the region holds the title, nothing of the cards
    expect(app.shows('id:picked-region')).toBe(true);
    expect(app.shows('id:part-team-card3 >> id:picked')).toBe(false);
    // the end four seconds on: the cards of the next scene come through the region; on that frame they are outlined,
    // and on the timeline they are marked with the title, the region still drawn
    await app.drag('id:card-range-to', { x: 160 });
    await app.waitFor('id:region-now-card3', { timeout: 5000 });
    expect(app.shows('id:picked-region')).toBe(true);
    await app.waitUntil(() => app.shows('id:part-team-card3 >> id:picked') && app.shows('id:part-intro-headline >> id:picked'), { timeout: 5000 });
    await app.screenshot(out(`region-span-${colorScheme}`));
  }, 60000);
