// Light and dark pictures of the Studio on the web target, against a running `moga serve` on its default port
// with a project that has a chat, examples, notes and a template (see "Desktop app" in AGENTS.md).
// nsh test --target web test/shots.test.tsx
import { open, test } from 'nsh/test';
import { pickFilter, pickOnFrame, SEEDED, quiet } from './place';
import { openWords } from './words';
import { said } from './said';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`studio ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    // open the conversation that has messages from the list of all of them (once the last one has opened)
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    // in a headless browser the page's first click only wakes it: spend it on the conversation's switch (it shows, so a
    // press that lands only flashes it)
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.press('id:sessions');
    await app.press('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');
    await app.waitFor('id:messages', { timeout: 15000 });
    await app.press('id:quote-moment');
    await app.wait(2500);
    await app.screenshot(out(`chat-${colorScheme}`));

    // the call to action at 6.6 s, picked on the preview; its stretch set on the feedback card
    await pickOnFrame(app, SEEDED.cta);
    await app.wait(1100);
    await app.screenshot(out(`pick-${colorScheme}`));
    await openWords(app);
    await app.press('id:toolbar-range-add-end');
    await app.waitFor('id:toolbar-range-to', { timeout: 5000 });
    await app.drag('id:toolbar-range-to', { x: -60 });
    await app.press('id:toolbar-bad');
    await app.type('id:toolbar-draft', '按下时形状来回变形');
    await app.wait(600);
    await app.screenshot(out(`feedback-${colorScheme}`));
    await app.press('id:toolbar-focus');
    await app.wait(1200);
    await app.screenshot(out(`solo-${colorScheme}`));
    await app.press('id:toolbar-focus');

    // a comment, opened from the play bar's row (a row of the chip it shares with a mark)
    await app.press('id:toolbar-close');
    await app.press(await said(app, '标题停太久，最后半秒画面是死的，提前接下一个动作'));
    await app.wait(1500);
    await app.screenshot(out(`comment-${colorScheme}`));

    await app.drag('id:inspector', { x: 220, y: 120 });
    await app.wait(600);
    await app.screenshot(out(`circle-${colorScheme}`));

    // a second tab: another composition, next to the first
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'teaser-slash');
    await app.press('id:palette-row-composition:teaser-slash');
    await app.waitFor('id:tab-tsx-compositions/teaser-slash.tsx', { timeout: 10000 });
    await app.wait(1500);
    await app.press('id:play');
    await app.wait(1200);
    await app.press('id:play');
    await app.drag('id:inspector', { x: 0 });
    await app.wait(1200);
    await app.screenshot(out(`tabs-${colorScheme}`));
    await app.press('label:合成 Tobs teaser');
    await app.wait(1500);

    // @ in the composer: open tabs first, then feedback, assets, what is on screen
    await app.type('id:composer', '@');
    await app.waitFor('id:suggestions', { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`mention-${colorScheme}`));
    await app.type('id:composer', '');

    // every conversation, Cursor-style, and back
    await app.press('id:sessions');
    await app.waitFor('id:session-list', { timeout: 5000 });
    await app.wait(600);
    await app.screenshot(out(`sessions-${colorScheme}`));
    await app.press('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');

    await app.press('label:素材');
    await app.waitFor('id:browser', { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`assets-${colorScheme}`));
    await pickFilter(app, 'kind-asset');
    await pickFilter(app, 'media-video');
    await app.wait(800);
    await app.screenshot(out(`library-${colorScheme}`));

    // a video brought in to learn from, as a tab, a part of its frame circled
    // a double click opens a card
    await app.press('label:打开素材 reference');
    await app.press('label:打开素材 reference');
    await app.waitFor('label:视频 reference', { timeout: 10000 });
    await quiet(app);
    await app.clear('id:clock');
    await app.type('id:clock', '12');
    await app.wait(1500);
    await app.drag('id:inspector', { x: 300, y: 160 });
    await app.wait(800);
    await app.screenshot(out(`reference-${colorScheme}`));
    await app.press('id:pick-close');

    // settings
    await app.press('id:rail-settings');
    await app.waitFor('id:settings', { timeout: 5000 });
    await app.wait(600);
    await app.screenshot(out(`settings-${colorScheme}`));
  }, 120000);
}
