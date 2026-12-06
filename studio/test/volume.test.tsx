// The preview's play row and header. Under the frame, one row: play, the bar, the clock, 批注, the volume chip and the
// loop button. The volume chip shows how loud it is heard; dragged sideways it goes up to 150%, a tap mutes and a
// second plays at 100% again, all remembered. In the header, up a level and the pick switches; in a narrow preview the
// switches fold into one settings button that opens them in words. At a desktop's size and an iPad's (the preview beside
// the conversation), light and dark.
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
/** Play, the bar, the clock, 批注, the volume and the loop button on one line. */
const oneLine = (app: App) => {
  const mid = (id: string) => app.layout(`id:${id}`)!.y + app.layout(`id:${id}`)!.height / 2;
  return ['playbar', 'clock-chip', 'comment-frame', 'volume', 'loop'].every((id) => Math.abs(mid(id) - mid('play')) < 2);
};

for (const [size, box] of Object.entries(SIZES))
  for (const colorScheme of ['light', 'dark'] as const)
    test(`the play row is one line and the volume chip mutes and turns up (${size}, ${colorScheme})`, async () => {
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
      expect(oneLine(app)).toBe(true);
      // the bar takes the width the rest leave, left of the clock
      expect(app.layout('id:playbar')!.x).toBeLessThan(app.layout('id:clock-chip')!.x);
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
        await app.keyboard.press('Escape');
        await app.wait(300);
      } else {
        expect(app.shows('id:preview-tools-inline')).toBe(true);
        expect(Math.abs(app.layout('id:pick-tool-lasso')!.y + app.layout('id:pick-tool-lasso')!.height / 2 - (header.y + header.height / 2))).toBeLessThan(2);
      }

      // a tap mutes, a second plays at 100%
      await app.press('id:volume');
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
      expect(oneLine(app)).toBe(true);
    }, 90000);
