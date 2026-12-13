// 批注 on every kind of library item, not only a composition (ops/note-on.ts), each as a composition takes it where it
// has the same thing to point at: a reference video at the playhead, over a stretch and in a circled part of its frame;
// a sound, which has the preview a video has (its card where the frame would be), at the playhead and over a stretch;
// a picture, with no time, whole from the row under it (批注 and 交给 Agent only) or in a part a box circles on it, with no time
// chips and no thumbs (a mark keeps a frame).
// nsh test --target web test/item-notes.test.tsx, against a seeded demo (node scripts/studio-seed.ts) served on 8790,
// with media/poster.png and media/beat.mp3 added to it.
import { expect, open, test } from 'nsh/test';
import { said } from './said';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN', send: 'enter' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
type App = Awaited<ReturnType<typeof open>>;
// the seeded project keeps every note: each run's words are its own
const RUN = Date.now().toString(36).slice(-4);

/** 批注 in the tab in front, the words typed and kept (Enter). */
async function comment(app: App, text: string, shot: string) {
  await app.press('id:comment-frame');
  await openWords(app, 5000);
  await app.waitFor('id:toolbar-draft', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out(shot));
  await app.type('id:toolbar-draft', text);
  await app.keyboard.press('enter');
  await app.wait(1200);
}

/** Opens a comment from 交给 Agent's list, then closes the list (Esc), leaving its card open. */
async function openFromBatch(app: App, text: string) {
  await app.press('id:hand-feedback');
  await app.waitFor(`id:batch-list >> label:${text}`, { timeout: 5000 });
  await app.press(`id:batch-list >> label:${text}`);
  await app.waitFor('id:said-card', { timeout: 5000 });
  await app.keyboard.press('Escape');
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
    // a circled part of the video's frame, over a stretch
    await app.drag('id:inspector', { x: 160, y: 90 });
    await app.waitFor('id:picked-region', { timeout: 5000 });
    await app.press('id:toolbar-range-add-end');
    await app.waitFor('id:toolbar-range-to', { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`item-notes-video-region-${colorScheme}`));
    const onPart = `这块颜色不对${RUN}${colorScheme[0]}`;
    await app.type('id:toolbar-draft', onPart);
    await app.keyboard.press('enter');
    await app.wait(1200);
    await app.keyboard.press('Escape');

    // a picture: whole, from the row under it (批注 and 交给 Agent only, as a video's row); no time and no thumbs
    await app.keyboard.press('F7');
    await app.waitFor('id:item-notes', { timeout: 10000 });
    expect(app.shows('id:hand-feedback')).toBe(true);
    expect(app.shows('id:item-notes-list')).toBe(false);
    await app.press('id:comment-frame');
    await openWords(app, 5000);
    await app.waitFor('id:toolbar-draft', { timeout: 5000 });
    expect(app.shows('id:toolbar-range')).toBe(false);
    expect(app.shows('id:toolbar-good')).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`item-notes-picture-toolbar-${colorScheme}`));
    const onPicture = `图里的字糊了${RUN}${colorScheme[0]}`;
    await app.type('id:toolbar-draft', onPicture);
    await app.keyboard.press('enter');
    await app.wait(1200);
    // the toolbar stays on the picture for the next thing to say: Esc lets it go; 交给 Agent lists the comment, its row opens it
    await app.keyboard.press('Escape');
    await app.waitUntil(() => !app.shows('id:toolbar-draft'), { timeout: 3000 });
    await openFromBatch(app, onPicture);
    await app.waitFor('id:said-card', { timeout: 5000 });
    // a picture has no clock: its card names no moment
    expect(app.texts().some((t) => /^\d+\.\d\d s · f\d+/.test(t))).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`item-notes-picture-${colorScheme}`));
    await app.press('id:said-close');
    // a part circled on the picture: the toolbar is on it, still with no time
    await app.drag('id:picture-region', { x: 200, y: 120 });
    await openWords(app, 5000);
    await app.waitFor('id:toolbar-draft', { timeout: 5000 });
    expect(app.shows('id:picked-region')).toBe(true);
    expect(app.shows('id:toolbar-range')).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`item-notes-picture-region-${colorScheme}`));
    const onPicturePart = `这里留白太少${RUN}${colorScheme[0]}`;
    await app.type('id:toolbar-draft', onPicturePart);
    await app.keyboard.press('enter');
    await app.wait(1200);
    await app.keyboard.press('Escape');
    await app.waitUntil(() => !app.shows('id:toolbar-draft'), { timeout: 3000 });
    // its row opens it with the part drawn again
    await openFromBatch(app, onPicturePart);
    await app.waitFor('id:picked-region', { timeout: 5000 });
    await app.press('id:said-close');

    // a sound: the preview a video has, its card where the frame would be, the play bar with its comment row, volume
    // and loop; played, the playhead follows what is heard
    await app.keyboard.press('F8');
    await app.waitFor('id:sound-frame', { timeout: 10000 });
    expect(app.shows('id:playbar')).toBe(true);
    expect(app.shows('id:loop')).toBe(true);
    expect(app.shows('id:item-notes')).toBe(false);
    await app.press('id:play');
    await app.wait(1500);
    await app.press('id:play');
    expect(app.texts().some((t) => /^0:0[1-9]/.test(t))).toBe(true);
    // a comment at the playhead, then over a stretch, its ends on the play bar
    await app.press('id:comment-frame');
    await app.waitFor('id:toolbar-range', { timeout: 5000 });
    await app.press('id:toolbar-range-add-end');
    await app.drag('id:toolbar-range-to', { x: 60 });
    await app.waitFor('id:note-span-to', { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`item-notes-sound-range-${colorScheme}`));
    const onSound = `鼓点太吵${RUN}${colorScheme[0]}`;
    await app.type('id:toolbar-draft', onSound);
    await app.keyboard.press('enter');
    await app.wait(1200);
    await app.keyboard.press('Escape');
    await app.press(await said(app, onSound));
    await app.waitFor('id:said-card', { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`item-notes-sound-${colorScheme}`));
  }, 90000);
