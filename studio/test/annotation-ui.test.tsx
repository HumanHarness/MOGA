// Annotations, as a person meets them: the play bar's row of what was said (shaped as the keyframe row, an icon each, an
// island naming the elements once one is open), the verdict on a fix (好了 / 还不行 only), and a comment on a picked
// element, which is about the frame it was picked on (not the element's whole stretch), may @ another element, and is
// saved by the send key as 批注 (the default): nothing waits in the composer, an agent reads it over MCP.
// nsh test --target web test/annotation-ui.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts) served
// on 8790.
import { expect, open, test } from 'nsh/test';
import { pickOnFrame, SEEDED } from './place';
import { said } from './said';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const SIMPLE = JSON.stringify({
  layout: {
    t: 'split',
    id: 'root',
    axis: 'row',
    kids: [
      { t: 'stack', id: 'a', tabs: ['chat'] },
      { t: 'stack', id: 'b', tabs: ['preview'] },
    ],
  },
});
const out = (name: string) => `../out/studio-nsh/annotation-${name}.png`;
/** The seeded comments: one on the headline, still open, one on the logo whose fix waits for the person's look. */
const HEADLINE = '标题和副标题挤在一起';
const LOGO = 'logo 再大一点，手机上看不清';

for (const colorScheme of ['light', 'dark'] as const)
  test(`annotations on the play bar, the verdict and a comment on a picked element (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': SIMPLE },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.waitFor('id:playbar-ticks', { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`row-${colorScheme}`));

    // the comment on the headline, open: its card, and on the row its island naming the element
    await app.press(await said(app, HEADLINE));
    await app.waitFor('id:said-card >> id:note-focus', { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`open-${colorScheme}`));
    await app.press('id:said-close');
    await app.waitUntil(() => !app.shows('id:said-card'), { timeout: 3000 });

    // the logo's fix waits for a look: 好了 and 还不行, nothing else
    await app.press(await said(app, LOGO));
    await app.waitFor('id:said-card >> id:note-focus', { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`verdict-${colorScheme}`));
    await app.press('id:said-close');
    await app.waitUntil(() => !app.shows('id:said-card'), { timeout: 3000 });

    // the cta picked at 6.6 s, well into its stretch: the toolbar's send menu offers 批注 alone too
    await pickOnFrame(app, SEEDED.cta);
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    // the send menu: 批注 is the default (marked so), the others have no key
    await app.press('id:toolbar-send-mode');
    await app.wait(300);
    await app.screenshot(out(`send-menu-${colorScheme}`));
    expect(app.shows('text:默认')).toBe(true);
    await app.keyboard.press('escape');
    await app.wait(200);
    // @ names other elements: the palette opens to pick, what is on screen first; two checked go in together
    const words = `这里按钮的阴影太重 ${colorScheme}`;
    await app.type('id:toolbar-draft', `${words}，参考 @`);
    await app.waitFor('id:pick-head', { timeout: 3000 });
    await app.waitFor('id:palette-group-now', { timeout: 3000 });
    // everything @ in the chat names is found too: the feedback already given
    await app.waitFor('id:palette-group-feedback', { timeout: 3000 });
    await app.type('id:palette-input', 'headl');
    await app.waitFor('id:palette-row-element:teaser#headline', { timeout: 5000 });
    await app.press('id:palette-row-element:teaser#headline');
    await app.clear('id:palette-input');
    await app.type('id:palette-input', 'cta');
    await app.waitFor('id:palette-row-now:element:teaser#cta', { timeout: 5000 });
    await app.press('id:palette-row-now:element:teaser#cta');
    await app.waitFor('id:pick-tray-now:element:teaser#cta', { timeout: 3000 });
    await app.wait(600);
    await app.screenshot(out(`mention-${colorScheme}`));
    await app.press('id:pick-confirm');
    // each goes in as a chip, its icon and its name (the note's words say @headline @cta where they are)
    await app.waitUntil(() => app.shows('id:toolbar-draft >> text:headline') && app.shows('id:toolbar-draft >> text:cta'), { timeout: 3000 });
    expect(app.shows('id:palette')).toBe(false);
    await app.type('id:toolbar-draft', '的阴影');
    await app.wait(200);
    await app.screenshot(out(`toolbar-${colorScheme}`));
    // the send key again: 批注, kept
    await app.keyboard.press('enter');
    await app.waitUntil(() => app.value('id:toolbar-draft') === '', { timeout: 5000 });
    // the toolbar closed (Escape leaves the field first, then the pick), off the play bar's row
    for (let i = 0; i < 3 && app.shows('id:selection-toolbar'); i++) {
      await app.keyboard.press('escape');
      await app.wait(300);
    }
    await app.wait(300);
    await app.screenshot(out(`made-${colorScheme}`));
    // 批注 alone: nothing waits in the composer
    expect(app.texts().some((t) => t.includes('这里按钮的阴影太重'))).toBe(false);
    // where it landed: the moment it was picked on (6.60 s), not where the cta comes in; its island says so
    await app.press(await said(app, `${words}，参考 @headline @cta 的阴影`));
    await app.waitFor('id:playbar-ticks >> id:tick-island-words', { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`made-open-${colorScheme}`));
    expect(app.texts()).toContain('cta · 0:06.60');
  }, 120000);
