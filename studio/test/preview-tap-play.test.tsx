// A tap on the empty space around the frame plays or pauses, as the play button does; a sideways drag there still
// moves time and neither plays nor pauses; a tap on the frame picks and never plays; and the tap leaves what is picked
// alone. A desktop window and an iPad held sideways, light and dark; the iPad's fingers: preview-tap-play-touch.test.tsx.
// nsh test --target web test/preview-tap-play.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

import { openWords } from './words';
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
    test(`a tap around the frame plays and pauses (${size.name}, ${colorScheme})`, async () => {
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
      // a mouse press lands in the middle of the space around the frame, which in this layout (the conversation and
      // the history beside the preview) is under the frame
      const mid = { x: around.x + around.width / 2, y: around.y + around.height / 2 };
      expect(mid.y > frame.y + frame.height || mid.x < frame.x || mid.x > frame.x + frame.width).toBe(true);
      // a press let go where it went down: a tap
      const tap = () => app.drag('id:preview-around', { x: 0, y: 0 });

      // a sideways drag moves time and does not play
      await app.drag('id:preview-around', { x: frame.width / 4, y: 0 });
      await app.waitUntil(() => seconds(app.value('id:clock')) > 2.5, { timeout: 3000 });
      await app.wait(300);
      expect(playingNow()).toBe(false);

      await app.clear('id:clock');
      await app.type('id:clock', '2');
      await app.submit('id:clock');
      await app.wait(300);

      // the toolbar open first (C: what the tab shows, at the playhead): the taps leave it as it is
      await app.keyboard.press('c');
      await openWords(app, 5000);
      await app.waitFor('id:toolbar-picked', { timeout: 5000 });
      // the toolbar's stretch (2.00 s, a frame) says what is picked
      const span = () => app.texts().find((t) => /^\d+\.\d\d( – \d+\.\d\d)? s$/.test(t)) ?? '';
      expect(span()).toBe('2.00 s');

      // a tap plays, the play button saying so; a second pauses
      await tap();
      await app.waitUntil(playingNow, { timeout: 3000 });
      await tap();
      await app.waitUntil(() => !playingNow(), { timeout: 3000 });
      expect(app.shows('id:toolbar-picked')).toBe(true);
      expect(span()).toBe('2.00 s');

      // a tap on the frame picks; it never plays
      await app.drag('id:inspector', { x: 0, y: 0 });
      await app.wait(500);
      expect(playingNow()).toBe(false);
    }, 90000);
