// The iPad's fingers on the preview: a tap on the empty space of its lower part (around the play bar) plays or pauses; a finger that slides
// past the slop, sideways or not, does not; a tap on the frame never plays. Light and dark.
// Headless (touches at a point): nsh test test/preview-tap-play-touch.test.tsx, against a freshly seeded demo
// (node scripts/studio-seed.ts). The mouse, with what is picked: preview-tap-play.test.tsx (web target).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const seconds = (v: string | null) => {
  const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(v ?? '');
  return m ? +m[1]! * 60 + +m[2]! : NaN;
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`a finger's tap below the canvas plays and pauses; a slide does not (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1180,
      height: 820,
      colorScheme,
      network: 'live',
      // headless iOS is a phone's idiom (the phone layout): the fingers go to the desktop layout, as an iPad's do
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
    const playingNow = () => app.shows('label:暂停');
    expect(playingNow()).toBe(false);
    const below = app.layout('id:preview-below')!;
    const frame = app.layout('id:stage-frame')!;
    // the lower part's padding left of the play bar: empty space
    const at = { x: 8, y: below.height / 2 };
    const tap = (id: number) => app.touch([{ id, actions: [{ type: 'down', target: 'id:preview-below', position: at }, { type: 'up' }] }]);

    await tap(1);
    await app.waitUntil(playingNow, { timeout: 3000 });
    await tap(2);
    await app.waitUntil(() => !playingNow(), { timeout: 3000 });

    // a slide sideways moves time and does not play
    const before = seconds(app.value('id:clock'));
    await app.touch([
      {
        id: 3,
        actions: [
          { type: 'down', target: 'id:preview-below', position: at },
          { type: 'move', position: { x: at.x + 4, y: at.y } },
          { type: 'move', position: { x: at.x + frame.width / 8, y: at.y } },
          { type: 'move', position: { x: at.x + frame.width / 4, y: at.y } },
          { type: 'up' },
        ],
      },
    ]);
    await app.waitUntil(() => seconds(app.value('id:clock')) > before + 0.5, { timeout: 3000 });
    await app.wait(300);
    expect(playingNow()).toBe(false);

    // a finger that wanders past the slop and comes back is a slide too: no play
    await app.touch([
      {
        id: 4,
        actions: [
          { type: 'down', target: 'id:preview-below', position: at },
          { type: 'move', position: { x: at.x, y: at.y + 30 } },
          { type: 'move', position: at },
          { type: 'up' },
        ],
      },
    ]);
    await app.wait(300);
    expect(playingNow()).toBe(false);

    // a finger that stays within the slop is still a tap
    await app.touch([
      {
        id: 5,
        actions: [{ type: 'down', target: 'id:preview-below', position: at }, { type: 'move', position: { x: at.x + 3, y: at.y + 2 } }, { type: 'up' }],
      },
    ]);
    await app.waitUntil(playingNow, { timeout: 3000 });
    await tap(6);
    await app.waitUntil(() => !playingNow(), { timeout: 3000 });

    // a tap on the frame picks; it never plays
    await app.touch([{ id: 7, actions: [{ type: 'down', target: 'id:inspector' }, { type: 'up' }] }]);
    await app.wait(500);
    expect(playingNow()).toBe(false);
  }, 60000);
