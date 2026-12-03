// Hovering a block on the timeline shows what one does with it, 引用 and 批注; each picks the block first. Only a block
// wide enough to keep its middle free for a click shows them (a narrow one: test/click-add.test.tsx).
// nsh test --target web test/timeline-hover.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

/** Zooms the timeline in until the headline's block is wide enough to show its buttons. */
async function wide(app: Awaited<ReturnType<typeof open>>) {
  for (let i = 0; i < 6 && (app.layout('id:part-intro-headline')?.width ?? 0) < 320; i++) {
    await app.keyboard.press('mod+plus');
    await app.wait(300);
  }
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`a hovered block offers 引用 and 批注 (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      // wide enough that the timeline shows a zoomed-in headline's block whole, its buttons at the right end too
      width: 1920,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:part-intro-headline', { timeout: 20000 });
    expect(app.shows('id:part-quote-intro-headline')).toBe(false);
    await wide(app);
    // the quote's chip made the composer taller and the timeline shorter: bring the headline's row back into view
    await app.scroll('id:tracks', 600);
    await app.hover('id:part-intro-sub');
    await app.hover('id:part-intro-headline');
    await app.waitFor('id:part-quote-intro-headline', { timeout: 3000 });
    expect(app.shows('id:part-comment-intro-headline')).toBe(true);
    await app.screenshot(out(`timeline-hover-${colorScheme}`));
    await app.press('id:part-quote-intro-headline');
    await app.waitFor('id:composer >> id:draft-chip', { timeout: 3000 });
    // the quote picked it: the toolbar that came up for the pick goes with the pick
    await app.press('id:toolbar-close');
    await wide(app);
    // the quote's chip made the composer taller and the timeline shorter: bring the headline's row back into view
    await app.scroll('id:tracks', 600);
    await app.hover('id:part-intro-sub');
    await app.hover('id:part-intro-headline');
    await app.waitFor('id:part-comment-intro-headline', { timeout: 3000 });
    await app.press('id:part-comment-intro-headline');
    // 批注: the toolbar's words take it, the 反馈与历史 panel stays shut
    await app.waitFor('id:toolbar-draft', { timeout: 3000 });
    await app.keyboard.press('f');
    expect(app.value('id:toolbar-draft')).toBe('f');
  }, 60000);
