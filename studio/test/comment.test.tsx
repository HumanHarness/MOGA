// M (the comment key) says something about the frame at the playhead: it opens a card already scoped to that frame of
// the open film, and the note lands at that time.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`comment on the current frame with M (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // a pick no longer opens the 反馈与历史 panel: the card is in it
    if (!app.shows('id:history')) await app.press('id:rail-history');
    // a clean header: no 好 / 不好, no time text
    expect(app.shows('id:mark-good')).toBe(false);
    expect(app.shows('id:timeline-selection')).toBe(false);
    await app.clear('id:clock');
    await app.type('id:clock', '6.2');
    await app.submit('id:clock');
    await app.keyboard.press('m');
    // the scope is there at once: this frame, of this film
    await app.waitFor('id:card-path', { timeout: 5000 });
    expect(app.shows('label:画面 6.20 s')).toBe(true);
    // the whole path, opened from the chip
    await app.press('id:card-path');
    expect(app.shows('id:level-frame')).toBe(true);
    expect(app.shows('id:level-composition')).toBe(true);
    expect(app.shows('id:feedback-draft')).toBe(true);
    await app.screenshot(out(`comment-frame-${colorScheme}`));
    await app.press('label:取消选中 >> nth=0');
    await app.wait(300);
    expect(app.shows('id:feedback-card')).toBe(false);
  }, 90000);
