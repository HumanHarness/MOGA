// A Marketplace item's player in the preview's 素材预览 tab (features/market-player.tsx) moves time as the preview does:
// the frame stands at the top of the room; held and dragged sideways on the frame or the room around it the clock
// moves (a drag across the frame is the whole clip) and playing stops; a tap plays or pauses; the play bar is the
// preview's own (the lg slider with its handle). On a desktop (the mouse) and on an iPad (a finger):
// nsh test test/market-player.test.tsx (no --target: touch needs the headless host).
import { expect, open, test } from 'nsh/test';

/** A tap on the frame: down and up where it went down. */
const tap = (app: Awaited<ReturnType<typeof open>>, id: number) =>
  app.touch([{ id, actions: [{ type: 'down', target: 'id:market-preview-frame', position: { x: 40, y: 40 } }, { type: 'up' }] }]);
const at = (app: Awaited<ReturnType<typeof open>>) => Number(/at ([\d.]+)/.exec(app.texts().find((t) => t.startsWith('at ')) ?? '')?.[1]);

for (const platform of ['macos', 'ios'] as const)
  test(`the market player scrubs and plays like the preview (${platform})`, async () => {
    const app = await open('./market-player-entry.tsx', {
      width: platform === 'ios' ? 1180 : 1440,
      height: platform === 'ios' ? 820 : 900,
      platform,
      storage: { 'moga.ask-analytics': 'off' },
    });
    await app.waitFor('id:market-preview-frame', { timeout: 10000 });
    const room = app.layout('id:market-preview-room')!;
    const frame = app.layout('id:market-preview-frame')!;
    // at the top of the room, not in its middle
    expect(Math.abs(frame.y - room.y)).toBeLessThan(1);
    expect(room.height - frame.height).toBeGreaterThan(40);
    // the preview's play bar: its handle and the time
    expect(app.shows('id:market-preview-handle')).toBe(true);
    expect(app.shows('text:0 s / 10 s')).toBe(true);

    const bar = () => app.layout('id:market-preview-bar')!;
    const left = bar().x;
    const width = bar().width;
    const stable = () => {
      expect(bar().x).toBe(left);
      expect(bar().width).toBe(width);
    };

    // a quarter of the frame's width to the right, on the frame: a quarter of the clip
    await app.drag('id:market-preview-frame', { x: frame.width / 4, y: 0 });
    await app.waitUntil(() => Math.abs(at(app) - 2.5) < 0.1, { timeout: 3000 });
    expect(app.shows('text:paused')).toBe(true);
    stable();
    // and back, on the room under the frame
    await app.touch([
      {
        id: 1,
        actions: [
          { type: 'down', target: 'id:market-preview-room', position: { x: room.width / 2, y: frame.height + 20 } },
          { type: 'move', position: { x: room.width / 2 - frame.width / 8, y: frame.height + 20 } },
          { type: 'move', position: { x: room.width / 2 - frame.width / 4, y: frame.height + 20 } },
          { type: 'up' },
        ],
      },
    ]);
    await app.waitUntil(() => at(app) < 0.1, { timeout: 3000 });

    stable();

    // a tap plays, another pauses; the button says so too
    await tap(app, 2);
    await app.waitFor('text:playing', { timeout: 2000 });
    expect(app.accessibility('id:market-preview-play')?.label).toContain('demo');
    await tap(app, 3);
    await app.waitFor('text:paused', { timeout: 2000 });
    await app.press('id:market-preview-play');
    await app.waitFor('text:playing', { timeout: 2000 });
  }, 60000);
