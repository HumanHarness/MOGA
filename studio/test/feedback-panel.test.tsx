// Feedback is written in the feedback panel, not over or beside the preview: picking a stretch brings the panel up
// (right of the preview the first time), its card at the head and what was said about the picked elements first; the
// preview keeps its whole width. A comment opened from the timeline opens in its row, not in a popover.
// nsh test --target web test/feedback-panel.test.tsx (against the demo project: node scripts/studio-seed.ts)
import { expect, open, test } from 'nsh/test';
import { pickOnFrame, SEEDED } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`write feedback in the feedback panel (${colorScheme})`, async () => {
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
    expect(app.shows('id:feedback-compose')).toBe(false);
    await app.screenshot(out(`panel-before-${colorScheme}`));
    // picking an element on the timeline brings the panel up, ready to write
    await pickOnFrame(app, SEEDED.cta);
    await app.waitFor('id:feedback-compose', { timeout: 5000 });
    await app.waitFor('id:feedback-draft', { timeout: 3000 });
    const card = app.layout('id:feedback-compose')!,
      frame = app.layout('id:stage-frame')!;
    expect(frame.x + frame.width <= card.x).toBe(true);
    await app.wait(500);
    await app.screenshot(out(`panel-picked-${colorScheme}`));
    await app.press('id:card-bad');
    // the field runs to several lines
    await app.type('id:feedback-draft', '按下时形状来回变形，看着很晃。\n回弹也太硬，最好像弹簧那样收住。');
    await app.waitFor('id:feedback-submit', { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`panel-writing-${colorScheme}`));
    // let go of the pick: the card goes, and the panel is the history alone
    await app.press('id:card-close');
    await app.waitUntil(() => !app.shows('id:feedback-compose'), { timeout: 3000 });
    expect(app.shows('id:feedback-hint')).toBe(false);
    // a comment on the timeline opens in its row
    await app.press('id:history >> label:批注：标题出现太慢');
    await app.waitFor('id:note-focus', { timeout: 5000 });
    expect(app.shows('id:said-card >> id:note-focus')).toBe(true);
    await app.wait(400);
    await app.screenshot(out(`panel-note-${colorScheme}`));
  }, 90000);
