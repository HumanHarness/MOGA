// Compare mode (a change before and after) takes the same gestures around its frames as the
// preview's own tab (preview-tap-play.test.tsx): a tap on the empty space around the frames plays or pauses, a sideways
// drag there moves time; presses on the frames themselves do neither.
// Desktop and iPad sizes, light and dark. Headless (touches at a point): nsh test test/compare-tap-play.test.tsx,
// against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, test } from 'nsh/test';
import { comparing, quiet } from './place';
import { open, THEMES } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const seconds = (v: string | null) => {
  const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(v ?? '');
  return m ? +m[1]! * 60 + +m[2]! : NaN;
};
const SIZES = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'ipad', width: 1180, height: 820 },
] as const;

for (const size of SIZES)
  for (const colorScheme of THEMES)
    test(`compare mode: a tap around the frames plays, a drag scrubs (${size.name}, ${colorScheme})`, async () => {
      const app = await open('./compare-timeline-entry.tsx', {
        width: size.width,
        height: size.height,
        colorScheme,
        locale: 'zh-CN',
        storage: { 'moga.settings': ZH },
      });
      await app.waitFor('id:clock', { timeout: 60000 });
      await quiet(app);
      // a composition of its own, written twice (its tab opens after that) and compared
      await app.keyboard.press('f7');
      await app.waitFor('id:tab-tsx-compositions/review.tsx', { timeout: 30000 });
      await comparing(app);
      // what changed is read: the playhead has gone to the first change, and goes nowhere by itself after
      await app.waitFor('id:playbar-range', { timeout: 10000 });
      const playingNow = () => app.shows('label:暂停');
      const clock = () => seconds(app.value('id:clock'));
      if (playingNow()) await app.press('id:play');
      await app.waitUntil(() => !playingNow(), { timeout: 3000 });
      // from early in the film, so playing does not run into its end
      await app.clear('id:clock');
      await app.type('id:clock', '1');
      await app.submit('id:clock');
      await app.waitUntil(() => clock() === 1, { timeout: 3000 });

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
      await app.touch([{ id: 4, actions: [{ type: 'down', target: 'id:compare-frame-input >> nth=0' }, { type: 'up' }] }]);
      await app.wait(500);
      expect(playingNow()).toBe(false);

      // Dragging on the other frame leaves the playhead alone too.
      const t = clock();
      await app.drag('id:compare-frame-input >> nth=1', { x: -60, y: 0 });
      await app.wait(300);
      expect(clock()).toBe(t);
      expect(playingNow()).toBe(false);
    }, 60000);
