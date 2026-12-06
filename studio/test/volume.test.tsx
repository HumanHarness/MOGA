// The preview's play row and header. Under the frame, one row: play, the bar, the clock, 批注, the volume chip and the
// loop button; in a preview too narrow for the bar to keep its room, the bar runs on a line of its own just above, and
// in a stage narrower than the controls they wrap under it. The volume chip shows how loud it is heard; dragged
// sideways it goes up to 150%, a tap mutes and a second plays at 100% again, all remembered. In the header, up a level
// and the pick switches; in a narrow preview the switches fold into one settings button that opens them in words. At a
// desktop's size, an iPad's (the preview beside the conversation) and a narrow window's, light and dark.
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
const CONTROLS = ['play', 'clock-chip', 'comment-frame', 'volume', 'loop'];
/** Play, the clock, 批注, the volume and the loop button on one line, with the bar on it or, when the row would leave it
 * too little room, on a line of its own just above, as wide as the row. */
const oneLine = (app: App, barAbove: boolean) => {
  const row = CONTROLS.every((id) => Math.abs(mid(app, id) - mid(app, 'play')) < 2);
  const bar = app.layout('id:playbar')!;
  const tools = app.layout('id:tool-row')!;
  if (!barAbove) return row && Math.abs(mid(app, 'playbar') - mid(app, 'play')) < 2;
  return row && bar.y + bar.height <= tools.y + 1 && bar.width > tools.width * 0.9;
};
/** The stage at its narrowest, beside the tab column: the bar above, and the controls wrapped under it, each inside the
 * stage's width rather than run on under the tab column, where they could not be pressed. */
const wrapped = (app: App) => {
  const bar = app.layout('id:playbar')!;
  const tools = app.layout('id:tool-row')!;
  return (
    bar.y + bar.height <= tools.y + 1 &&
    CONTROLS.every((id) => {
      const r = app.layout(`id:${id}`)!;
      return r.x >= tools.x - 1 && r.x + r.width <= tools.x + tools.width + 1;
    })
  );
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
      // beside the conversation on an iPad, the row leaves the bar too little room: it runs above; in a narrow window
      // the stage is at its narrowest and the controls wrap under it
      const above = size !== 'desktop';
      const fits = () => (size === 'narrow' ? wrapped(app) : oneLine(app, above));
      expect(fits()).toBe(true);
      // the bar takes the width the rest leave, left of the clock, and never less than a useful length
      if (!above) expect(app.layout('id:playbar')!.x).toBeLessThan(app.layout('id:clock-chip')!.x);
      expect(app.layout('id:playbar')!.width).toBeGreaterThan(140);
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
