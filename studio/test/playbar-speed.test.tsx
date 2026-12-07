// Dragging the play bar with a key held (time-view.ts timeSpeed): Alt (Option) moves time a tenth as fast as the
// pointer, for landing on an exact frame, Shift three times as fast; with no key the bar's handle follows the pointer.
// Headless: nsh test test/playbar-speed.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
// the seeded teaser's length, as the clock shows it
const DURATION = 10.667;
const seconds = (v: string | null) => {
  const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(v ?? '');
  return m ? +m[1]! * 60 + +m[2]! : NaN;
};

test('Alt drags the play bar slowly, Shift quickly', async () => {
  const app = await open('../App.tsx', {
    width: 1600,
    height: 1000,
    network: 'live',
    platform: 'macos',
    locale: 'zh-CN',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:playbar', { timeout: 20000 });
  const at = async (t: string) => {
    await app.clear('id:clock');
    await app.type('id:clock', t);
    await app.submit('id:clock');
    await app.wait(300);
  };
  const bar = app.layout('id:playbar')!;
  // a tenth of the bar to the right is a tenth of the film with no key held
  const step = bar.width / 10;
  const film = (DURATION * step) / bar.width;
  const dragBy = async (keys: string | null) => {
    if (keys) await app.keyboard.down(keys);
    await app.drag('id:playbar-handle', { x: step, y: 0 });
    if (keys) await app.keyboard.up(keys);
    await app.wait(300);
  };

  await at('2');
  await dragBy(null);
  expect(Math.abs(seconds(app.value('id:clock')) - (2 + film))).toBeLessThan(0.1);

  await at('2');
  await dragBy('alt');
  expect(Math.abs(seconds(app.value('id:clock')) - (2 + film * 0.1))).toBeLessThan(0.1);

  await at('2');
  await dragBy('shift');
  expect(Math.abs(seconds(app.value('id:clock')) - (2 + film * 3))).toBeLessThan(0.15);
}, 60000);
