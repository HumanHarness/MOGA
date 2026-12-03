// The playhead's bar under the preview: a press anywhere on it jumps there; held and dragged, wherever it went down,
// the playhead moves by the pointer's travel. Drawn as the card's range slider: a thick track cut around a line handle.
// nsh test --target web test/playbar.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
/** The clock's time, in seconds (it shows m:ss.cc). */
const secs = (v: string | null) => {
  const [m, s] = (v ?? '0:0').split(':');
  return +m! * 60 + +s!;
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`the play bar jumps on a press and scrubs by a drag from anywhere (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    const bar = app.layout('id:playbar')!;
    const d = 10.7;
    // a press (a drag that goes nowhere) in the middle: the playhead is there
    await app.drag('id:playbar', { x: 0 });
    await app.wait(200);
    expect(Math.abs(secs(app.value('id:clock')) - 0.5 * (d - 1 / 30))).toBeLessThan(0.3);
    await app.screenshot(out(`playbar-${colorScheme}`));
    // from 2 s, a drag from the middle a tenth of the bar to the right: from where the playhead was, not from the middle
    await app.clear('id:clock');
    await app.type('id:clock', '2');
    await app.submit('id:clock');
    await app.wait(200);
    await app.drag('id:playbar', { x: bar.width * 0.1 });
    await app.wait(200);
    expect(Math.abs(secs(app.value('id:clock')) - (2 + 0.1 * (d - 1 / 30)))).toBeLessThan(0.3);
  }, 60000);
