// A clip dragged again at once, held while the rows are read again with its first move (#2457): the drag goes on with
// the hand, drawn where the hand has it all the while, and both moves are written, so two undos take them back one by
// one. Pressed on the clip, on its lower half (with the halves on, what a mouse presses) and on its tail's grip (a
// trim). Touch runs headless only. Against a running `moga serve` on its default port with the seeded demo's track
// composition (node scripts/studio-seed.ts --tracks): nsh test test/timeline-drag-again.test.tsx
import { expect, open, test } from 'nsh/test';
import { openTimeline } from './open-timeline';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const CLIP = 'id:timeline-clip-v2/title';

for (const [what, target, side] of [
  ['the clip', CLIP, 'x'],
  ['its lower half', 'id:timeline-clip-in-v2/title', 'x'],
  ["its tail's grip", 'id:timeline-tail-v2/title', 'end'],
] as const)
  test(`a clip pressed again at once on ${what} goes on with the hand while the rows are read again, and both edits are written`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme: 'light',
      network: 'live',
      platform: 'macos',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await openTimeline(app, 'cut');
    // the magnet off, so the clip lands where the hand lets it go
    await app.press('id:timeline-snap');
    await app.wait(600);
    // where the moved side is: the clip's left for a move, its right for a tail trim
    const at = () => {
      const c = app.layout(CLIP)!;
      return side === 'x' ? c.x : c.x + c.width;
    };
    const before = at();
    const y = app.layout(target)!.height / 2;
    const steps = (from: number, to: number) =>
      Array.from({ length: 10 }, (_, k) => ({ type: 'move' as const, position: { x: from + ((to - from) * (k + 1)) / 10, y } }));
    // dragged, let go, and pressed again the next frame, before the rows have the first edit: held while they read it back
    const first = [{ type: 'down' as const, target, position: { x: 2, y } }, ...steps(2, 62), { type: 'up' as const }];
    const wait = first.map(() => ({ type: 'pause' as const }));
    await app.touch([
      { id: 1, actions: first },
      { id: 2, actions: [...wait, { type: 'down', target, position: { x: 2, y } }, ...steps(2, 22)] },
    ]);
    await app.wait(2500);
    // held without moving while the rows read the first edit back: drawn where the hand has it, not that far again
    expect(Math.abs(at() - (before + 80))).toBeLessThan(8);
    await app.touch([{ id: 2, actions: [...steps(22, 42), { type: 'up' }] }]);
    await app.wait(2500);
    expect(Math.abs(at() - (before + 100))).toBeLessThan(8);
    await app.keyboard.press('mod+z');
    await app.wait(2000);
    expect(Math.abs(at() - (before + 60))).toBeLessThan(8);
    await app.keyboard.press('mod+z');
    await app.wait(2000);
    expect(Math.abs(at() - before)).toBeLessThan(2);
    await app.press('id:timeline-snap');
    await app.wait(400);
  }, 120000);
