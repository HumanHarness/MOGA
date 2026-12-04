// Moving time on the preview: held and dragged sideways on the empty space around the frame, the playhead moves (a
// drag across the frame's width is the whole film, as the wheel); vertical travel does nothing. The play bar's hint
// says how time moves. Headless (touches): nsh test test/preview-drag-time.test.tsx, against a freshly seeded demo
// (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
// the seeded teaser's length, as the clock shows it
const DURATION = 10.667;
const seconds = (v: string | null) => {
  const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(v ?? '');
  return m ? +m[1]! * 60 + +m[2]! : NaN;
};

test('a sideways drag around the frame moves time; up and down does not', async () => {
  const app = await open('../App.tsx', {
    width: 1600,
    height: 1000,
    network: 'live',
    platform: 'macos',
    locale: 'zh-CN',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  // headless draws no stage (it is a web view): the frame's box is enough
  await app.waitFor('id:stage-frame', { timeout: 20000 });
  await app.clear('id:clock');
  await app.type('id:clock', '2');
  await app.submit('id:clock');
  await app.wait(300);
  const around = app.layout('id:preview-around')!;
  const frame = app.layout('id:stage-frame')!;
  // below the frame, on the empty space: a quarter of the frame's width to the right is a quarter of the film
  const at = { x: frame.x + frame.width / 2 - around.x, y: frame.y + frame.height + 20 - around.y };
  expect(at.y).toBeLessThan(around.height);
  await app.touch([
    {
      id: 1,
      actions: [
        { type: 'down', target: 'id:preview-around', position: at },
        { type: 'move', position: { x: at.x + frame.width / 8, y: at.y } },
        { type: 'move', position: { x: at.x + frame.width / 4, y: at.y + 30 } },
        { type: 'up' },
      ],
    },
  ]);
  await app.waitUntil(() => Math.abs(seconds(app.value('id:clock')) - (2 + DURATION / 4)) < 0.1, { timeout: 3000 });
  // straight up and down: time stays
  const before = seconds(app.value('id:clock'));
  await app.touch([
    {
      id: 2,
      actions: [{ type: 'down', target: 'id:preview-around', position: at }, { type: 'move', position: { x: at.x, y: at.y - 40 } }, { type: 'up' }],
    },
  ]);
  await app.wait(200);
  expect(seconds(app.value('id:clock'))).toBe(before);
}, 60000);
