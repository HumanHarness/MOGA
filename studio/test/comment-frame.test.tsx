// The preview's 批注 button, right of the play bar: feedback on the whole frame shown with nothing picked first. It opens
// the same selection toolbar, about the playhead's frame and every element drawn on it (grounds included, none left
// out), and the note it makes names them all.
// nsh test --target web test/comment-frame.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN', send: 'enter' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
// what the seeded teaser draws at 1.2 s: the intro's title and everything under and over it
const ON_FRAME = ['intro-footage', 'intro-shade', 'intro-glow', 'vignette', 'kicker', 'headline', 'sub', 'frame-tl', 'frame-br', 'rec', 'intro-grain'];

for (const colorScheme of ['light', 'dark'] as const)
  test(`批注 comments on the whole frame and names every element on it (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.clear('id:clock');
    await app.type('id:clock', '1.2');
    await app.submit('id:clock');
    await app.wait(400);
    // beside the play bar, on its row
    const bar = app.layout('id:playbar')!;
    const button = app.layout('id:comment-frame')!;
    expect(button.x).toBeGreaterThan(bar.x + bar.width - 1);
    await app.screenshot(out(`comment-frame-${colorScheme}`));
    await app.press('id:comment-frame');
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await app.hover('id:toolbar-range');
    // the toolbar is about the frame and the elements on it, all of them
    await app.waitUntil(() => app.texts().some((t) => t === `${ON_FRAME.length} 个组件`), { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`comment-frame-open-${colorScheme}`));
    const text = `整帧太暗 ${colorScheme}`;
    // noted from the card in 历史 (the toolbar's send would also hand it to the agent): its row there says it is about
    // every element of the frame
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.type('id:feedback-draft', text);
    await app.keyboard.press('enter');
    await app.waitFor(`id:history >> text:${text}`, { timeout: 8000 });
    const where = app.texts().find((t) => ON_FRAME.every((id) => t.includes(id)));
    expect(where).toBeTruthy();
  }, 60000);
