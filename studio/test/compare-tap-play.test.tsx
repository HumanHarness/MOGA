// A compare tab (a change before and after, opened from the history) takes the same gestures around its frames as the
// preview's own tab (preview-tap-play.test.tsx): a tap on the empty space around the frames plays or pauses, a sideways
// drag there moves time; a tap on a frame does not play, and the wipe's line is dragged without moving time.
// Desktop and iPad sizes, light and dark. Headless (touches at a point): nsh test test/compare-tap-play.test.tsx,
// against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { compareSetting } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
// a step of the demo's history: it opens in a compare tab
const STEP = '结尾 logo 放大到 260，看得清';
const seconds = (v: string | null) => {
  const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(v ?? '');
  return m ? +m[1]! * 60 + +m[2]! : NaN;
};
const SIZES = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'ipad', width: 1180, height: 820 },
] as const;

for (const size of SIZES)
  for (const colorScheme of ['light', 'dark'] as const)
    test(`a compare tab: a tap around the frames plays, a drag scrubs (${size.name}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        width: size.width,
        height: size.height,
        colorScheme,
        network: 'live',
        platform: 'macos',
        locale: 'zh-CN',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
      });
      await app.waitFor('id:stage-frame', { timeout: 20000 });
      if (!app.shows('id:history')) await app.press('id:rail-history');
      await app.waitFor('id:history', { timeout: 10000 });
      await app.waitFor(`id:history >> text:${STEP}`, { timeout: 10000 });
      await app.press(`id:history >> text:${STEP}`);
      await app.waitFor('id:compare-side', { timeout: 10000 });
      await app.wait(500);
      const playingNow = () => app.shows('label:暂停');
      const clock = () => seconds(app.value('id:clock'));
      if (playingNow()) await app.press('id:play');
      await app.waitUntil(() => !playingNow(), { timeout: 3000 });
      // from early in the film, so playing does not run into its end
      await app.clear('id:clock');
      await app.type('id:clock', '1');
      await app.submit('id:clock');
      await app.wait(300);

      // a point in the space around the frames: under them where there is room, else beside them
      const around = app.layout('id:preview-around')!;
      const frames = app.layout('id:compare-side')!;
      const below = frames.y + frames.height + 12;
      const at =
        below < around.y + around.height - 4
          ? { x: frames.x + frames.width / 2 - around.x, y: below - around.y }
          : { x: Math.max(4, frames.x - around.x - 12), y: frames.y + frames.height / 2 - around.y };
      const tap = (id: number) => app.touch([{ id, actions: [{ type: 'down', target: 'id:preview-around', position: at }, { type: 'up' }] }]);

      // a tap plays, a second pauses
      await tap(1);
      await app.waitUntil(playingNow, { timeout: 3000 });
      await tap(2);
      await app.waitUntil(() => !playingNow(), { timeout: 3000 });

      // a sideways drag moves time and does not play
      const before = clock();
      const step = frames.width / 4;
      await app.touch([
        {
          id: 3,
          actions: [
            { type: 'down', target: 'id:preview-around', position: at },
            { type: 'move', position: { x: at.x + 4, y: at.y } },
            { type: 'move', position: { x: at.x + step, y: at.y } },
            { type: 'up' },
          ],
        },
      ]);
      await app.waitUntil(() => clock() > before + 0.3, { timeout: 3000 });
      await app.wait(300);
      expect(playingNow()).toBe(false);

      // a tap on a frame does not play
      await app.touch([{ id: 4, actions: [{ type: 'down', target: 'id:compare-drag >> nth=0' }, { type: 'up' }] }]);
      await app.wait(500);
      expect(playingNow()).toBe(false);

      // the wipe: its line follows a drag on the frame, and time stays where it was
      await compareSetting(app, 'look-wipe');
      await app.waitFor('id:wipe', { timeout: 5000 });
      const t = clock();
      const wipe = app.layout('id:wipe')!;
      await app.touch([
        {
          id: 5,
          actions: [
            { type: 'down', target: 'id:wipe', position: { x: wipe.width / 2, y: wipe.height / 2 } },
            { type: 'move', position: { x: wipe.width / 2 + 20, y: wipe.height / 2 } },
            { type: 'move', position: { x: wipe.width / 4, y: wipe.height / 2 } },
            { type: 'up' },
          ],
        },
      ]);
      await app.wait(300);
      expect(clock()).toBe(t);
      expect(playingNow()).toBe(false);
      // a tap on the wiped frame does not play either
      await app.touch([{ id: 6, actions: [{ type: 'down', target: 'id:wipe' }, { type: 'up' }] }]);
      await app.wait(500);
      expect(playingNow()).toBe(false);
    }, 60000);
