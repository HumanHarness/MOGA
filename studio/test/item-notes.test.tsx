// 批注 on every kind of library item, not only a composition (ops/note-on.ts): a reference video takes a comment at the
// playhead, on the play bar's row as a composition's does; a picture, with no play bar, takes one whole from the row
// under it (item-notes.tsx), with no time chips and no thumbs (a mark keeps a frame); a sound takes one at where it is heard.
// nsh test --target web test/item-notes.test.tsx, against a seeded demo (node scripts/studio-seed.ts) served on 8790,
// with media/poster.png and media/beat.mp3 added to it.
import { expect, open, test } from 'nsh/test';
import { said } from './said';

const ZH = JSON.stringify({ ui: 'zh-CN', send: 'enter' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
type App = Awaited<ReturnType<typeof open>>;
// the seeded project keeps every note: each run's words are its own
const RUN = Date.now().toString(36).slice(-4);

/** 批注 in the tab in front, the words typed and kept (Enter). */
async function comment(app: App, text: string, shot: string) {
  await app.press('id:comment-frame');
  await app.waitFor('id:toolbar-draft', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out(shot));
  await app.type('id:toolbar-draft', text);
  await app.keyboard.press('enter');
  await app.wait(1200);
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`批注 on a video, a picture and a sound (${colorScheme})`, async () => {
    const app = await open('./item-notes-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.toolbar-at': JSON.stringify({ x: 4000, b: 4000 }) },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });

    // a video: at the playhead, then on the play bar's row
    await app.keyboard.press('F6');
    await app.waitFor('id:comment-frame', { timeout: 10000 });
    await app.wait(1500);
    const onVideo = `视频这里太暗${RUN}${colorScheme[0]}`;
    await comment(app, onVideo, `item-notes-video-toolbar-${colorScheme}`);
    await app.press(await said(app, onVideo));
    await app.waitFor('id:said-card', { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`item-notes-video-${colorScheme}`));
    await app.press('id:said-close');

    // a picture: whole, from the row under it; no time and no thumbs
    await app.keyboard.press('F7');
    await app.waitFor('id:item-notes', { timeout: 10000 });
    await app.press('id:comment-frame');
    await app.waitFor('id:toolbar-draft', { timeout: 5000 });
    expect(app.shows('id:toolbar-range')).toBe(false);
    expect(app.shows('id:toolbar-good')).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`item-notes-picture-toolbar-${colorScheme}`));
    const onPicture = `图里的字糊了${RUN}${colorScheme[0]}`;
    await app.type('id:toolbar-draft', onPicture);
    await app.keyboard.press('enter');
    await app.waitFor(`id:item-notes-list >> label:${onPicture}`, { timeout: 5000 });
    // the toolbar stays on the picture for the next thing to say: Esc lets it go, then the chip opens the comment
    await app.keyboard.press('Escape');
    await app.waitUntil(() => !app.shows('id:toolbar-draft'), { timeout: 3000 });
    await app.press(`id:item-notes-list >> label:${onPicture}`);
    await app.waitFor('id:said-card', { timeout: 5000 });
    // a picture has no clock: its card names no moment
    expect(app.texts().some((t) => /^\d+\.\d\d s · f\d+/.test(t))).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`item-notes-picture-${colorScheme}`));
    await app.press('id:said-close');

    // a sound: at where it is heard
    await app.keyboard.press('F8');
    await app.waitFor('id:item-notes', { timeout: 10000 });
    await app.press('id:comment-frame');
    await app.waitFor('id:toolbar-range', { timeout: 5000 });
    const onSound = `鼓点太吵${RUN}${colorScheme[0]}`;
    await app.type('id:toolbar-draft', onSound);
    await app.keyboard.press('enter');
    await app.waitFor(`id:item-notes-list >> label:${onSound}`, { timeout: 5000 });
    await app.screenshot(out(`item-notes-sound-${colorScheme}`));
  });
