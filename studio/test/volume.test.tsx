// The preview's play bar and controls, and its header. Under the frame, the play bar on a line of its own, the
// preview's whole width; under it the controls: play (and bake, then play where the preview bakes) and 批注 (as tall as
// play) at the left, the clock, the volume chip
// and the loop button at the right; in a stage narrower than the controls the right group wraps under, still inside it.
// The volume chip shows how loud it is heard; dragged sideways it goes up to 150%, a tap mutes and a second plays at
// 100% again, all remembered. In the header, up a level and the pick switches; in a narrow preview the switches fold
// into one settings button that opens them in words. At a desktop's size, an iPad's (the preview beside the
// conversation) and a narrow window's, light and dark.
// nsh test --target web test/volume.test.tsx, against a seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { quiet } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
// the conversation and the preview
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
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const SIZES = { desktop: { width: 1440, height: 900 }, ipad: { width: 1180, height: 820 }, narrow: { width: 900, height: 820 } };

type App = Awaited<ReturnType<typeof open>>;
const label = (app: App, id: string) => app.accessibility(`id:${id}`)?.label ?? '';
const mid = (app: App, id: string) => app.layout(`id:${id}`)!.y + app.layout(`id:${id}`)!.height / 2;
const CONTROLS = ['play', 'comment-frame', 'clock-chip', 'volume', 'loop'];
/** The bar above the controls, as wide as their row; play leftmost with 批注 beside it at the same height, the loop
 * button at the row's right end; every control inside the row (none run on under the tab column, where presses would
 * not reach them); and, with `line`, all of them on one line. */
const laidOut = (app: App, line: boolean) => {
  const bar = app.layout('id:playbar')!;
  const tools = app.layout('id:tool-row')!;
  const play = app.layout('id:play')!;
  const annotate = app.layout('id:comment-frame')!;
  const loop = app.layout('id:loop')!;
  const inside = CONTROLS.every((id) => {
    const r = app.layout(`id:${id}`)!;
    return r.x >= tools.x - 1 && r.x + r.width <= tools.x + tools.width + 1;
  });
  return (
    bar.y + bar.height <= tools.y + 1 &&
    bar.width > tools.width * 0.95 &&
    Math.abs(play.x - tools.x) < 2 &&
    annotate.x > play.x + play.width &&
    Math.abs(annotate.height - play.height) < 1 &&
    Math.abs(mid(app, 'comment-frame') - mid(app, 'play')) < 2 &&
    Math.abs(loop.x + loop.width - (tools.x + tools.width)) < 2 &&
    inside &&
    (!line || CONTROLS.every((id) => Math.abs(mid(app, id) - mid(app, 'play')) < 2))
  );
};

for (const [size, box] of Object.entries(SIZES))
  for (const colorScheme of ['light', 'dark'] as const)
    test(`the play bar runs over the controls and the volume chip mutes and turns up (${size}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        ...box,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': SIMPLE, 'moga.volume': '0.6' },
      });
      await app.waitFor('id:stage-ready', { timeout: 20000 });
      await quiet(app);
      await app.screenshot(out(`volume-${size}-${colorScheme}`));
      // at a desktop's size the controls are one line; beside the conversation on an iPad (with bake, then play beside
      // play) and in a narrow window the right group wraps under play, still at the right
      const fits = () => laidOut(app, size === 'desktop');
      expect(fits()).toBe(true);
      // the clock, the volume and the loop in that order at the right
      if (size !== 'narrow') expect(app.layout('id:clock-chip')!.x).toBeLessThan(app.layout('id:volume')!.x);
      expect(app.layout('id:volume')!.x).toBeLessThan(app.layout('id:loop')!.x);
      // the level it had last time, on the chip
      expect(label(app, 'volume')).toBe('音量 60%');
      expect(app.shows('id:volume >> text:60%')).toBe(true);

      // the pick switches are in the header; a narrow one folds them into its settings button
      const header = app.layout('id:header-preview')!;
      if (size === 'narrow') {
        expect(app.shows('id:preview-tools-inline')).toBe(false);
        await app.press('id:preview-tools');
        await app.waitFor('id:preview-tools-panel', { timeout: 3000 });
        expect(app.shows('id:pick-tool-lasso')).toBe(true);
        await app.screenshot(out(`preview-tools-open-${size}-${colorScheme}`));
        // the button shuts it again
        await app.press('id:preview-tools');
        await app.waitUntil(() => !app.shows('id:preview-tools-panel'), { timeout: 3000 });
        await app.wait(500);
      } else {
        expect(app.shows('id:preview-tools-inline')).toBe(true);
        expect(Math.abs(app.layout('id:pick-tool-lasso')!.y + app.layout('id:pick-tool-lasso')!.height / 2 - (header.y + header.height / 2))).toBeLessThan(2);
      }

      // a tap mutes, a second plays at 100%
      await app.press('id:volume');
      await app.wait(300);
      await app.waitUntil(() => label(app, 'volume') === '音量 0%', { timeout: 3000 });
      expect(app.storage()['moga.muted']).toBe('1');
      await app.screenshot(out(`volume-muted-${size}-${colorScheme}`));
      await app.press('id:volume');
      await app.waitUntil(() => label(app, 'volume') === '音量 100%', { timeout: 3000 });
      expect(app.storage()['moga.muted']).toBe('0');

      // dragged right, it plays louder than the film, up to 150% and no further
      await app.drag('id:volume', { x: 30, y: 0 });
      await app.waitUntil(() => label(app, 'volume') === '音量 130%', { timeout: 3000 });
      await app.screenshot(out(`volume-loud-${size}-${colorScheme}`));
      await app.drag('id:volume', { x: 200, y: 0 });
      await app.waitUntil(() => label(app, 'volume') === '音量 150%', { timeout: 3000 });
      expect(app.storage()['moga.volume']).toBe('1.5');
      expect(fits()).toBe(true);
    }, 90000);
