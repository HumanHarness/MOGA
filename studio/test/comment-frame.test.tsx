// The preview's 批注 button, beside play under the play bar: feedback on what the tab shows, as one whole, at the playhead, with
// nothing picked first. It opens the same selection toolbar, about the composition (整段 teaser), never picking the
// elements drawn there (comment-previewed.test.tsx: a nested composition's and an element's tab, and a pick kept).
// nsh test --target web test/comment-frame.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { said } from './said';
import { quiet } from './place';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN', send: 'enter' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`批注 comments on the composition shown, whole (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await quiet(app);
    await app.clear('id:clock');
    await app.type('id:clock', '1.2');
    await app.submit('id:clock');
    await app.wait(400);
    // under the play bar, right of play and as tall as it
    const bar = app.layout('id:playbar')!;
    const play = app.layout('id:play')!;
    const button = app.layout('id:comment-frame')!;
    expect(button.y).toBeGreaterThan(bar.y + bar.height - 1);
    expect(button.x).toBeGreaterThan(play.x + play.width - 1);
    expect(button.height).toBe(play.height);
    await app.screenshot(out(`comment-frame-${colorScheme}`));
    await app.press('id:comment-frame');
    await openWords(app, 5000);
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    // the toolbar is about the composition, one whole: no element is picked
    await app.waitFor('id:level-composition', { timeout: 5000 });
    expect(app.shows('id:toolbar-range')).toBe(true);
    expect(app.texts().some((t) => t.endsWith('个组件'))).toBe(false);
    expect(app.shows('id:picked-box-headline')).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`comment-frame-open-${colorScheme}`));
    const text = `整帧太暗 ${colorScheme}`;
    // noted (Enter: 批注, the default, kept and not handed to the agent): it lands on the play bar's row (its own icon, or a
    // row of the chip it shares with what was said at the same moment)
    await app.type('id:toolbar-draft', text);
    await app.keyboard.press('enter');
    // (the note's toolbar closed first: it floats over the bar)
    await app.keyboard.press('Escape');
    await app.wait(300);
    await said(app, text, 8000);
  }, 60000);
