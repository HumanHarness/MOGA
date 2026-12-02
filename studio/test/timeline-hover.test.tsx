// Hovering a block on the timeline shows what one does with it, 引用 and 批注; each picks the block first.
// nsh test --target web test/timeline-hover.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a hovered block offers 引用 and 批注 (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:part-intro-headline', { timeout: 20000 });
    expect(app.shows('id:part-quote-intro-headline')).toBe(false);
    await app.hover('id:part-intro-headline');
    await app.waitFor('id:part-quote-intro-headline', { timeout: 3000 });
    expect(app.shows('id:part-comment-intro-headline')).toBe(true);
    await app.screenshot(out(`timeline-hover-${colorScheme}`));
    await app.press('id:part-quote-intro-headline');
    await app.waitFor('id:composer >> id:draft-chip', { timeout: 3000 });
    await app.hover('id:part-intro-headline');
    await app.press('id:part-comment-intro-headline');
    await app.waitFor('id:feedback-draft', { timeout: 3000 });
  }, 60000);
