// The preview's canvas takes presses as a canvas: around the frame a sideways drag draws a box and a tap lets go of
// what is picked, and neither plays nor moves time; a tap on the frame picks and never plays. A desktop window and an
// iPad held sideways, light and dark. A tap or a drag below the canvas, around the play bar, plays or moves time:
// preview-tap-play-touch.test.tsx and preview-drag-time.test.tsx.
// nsh test --target web test/preview-tap-play.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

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
  for (const colorScheme of ['light', 'dark'] as const)
    test(`a tap or a drag on the canvas never plays or moves time (${size.name}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        width: size.width,
        height: size.height,
        colorScheme,
        network: 'live',
        locale: 'zh-CN',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
      });
      await app.waitFor('id:stage-ready', { timeout: 30000 });
      await app.clear('id:clock');
      await app.type('id:clock', '2');
      await app.submit('id:clock');
      await app.wait(300);
      // the play button's label says which: 暂停 while playing
      const playingNow = () => app.shows('label:暂停');
      expect(playingNow()).toBe(false);
      const around = app.layout('id:preview-around')!;
      const frame = app.layout('id:stage-frame')!;
      // a mouse press lands in the middle of the room, which in this layout (the conversation and the history beside
      // the preview) is the canvas under the frame
      const mid = { x: around.x + around.width / 2, y: around.y + around.height / 2 };
      expect(mid.y > frame.y + frame.height || mid.x < frame.x || mid.x > frame.x + frame.width).toBe(true);

      // on the canvas a sideways drag draws a box: time stays and nothing plays
      await app.drag('id:preview-around', { x: frame.width / 4, y: 0 });
      await app.wait(300);
      expect(seconds(app.value('id:clock'))).toBe(2);
      expect(playingNow()).toBe(false);
      // and a tap there lets go of what is picked; it never plays
      await app.drag('id:preview-around', { x: 0, y: 0 });
      await app.wait(500);
      expect(playingNow()).toBe(false);

      // a tap on the frame picks; it never plays
      await app.drag('id:inspector', { x: 0, y: 0 });
      await app.wait(500);
      expect(playingNow()).toBe(false);
    }, 90000);
