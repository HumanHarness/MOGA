// Where the frame stands in the preview: at the top, as far from it as from the sides (--space-7), so the height left
// over goes under it, by the play bar; with less room than that over it (the frame bound by the height), as high as
// it can, which is where it stood before. Still centred sideways. With the tabs down either side or along the header,
// a landscape and a portrait composition. nsh test --target web test/preview-top.test.tsx (the headless host keeps its
// window at 1440 × 900), against a seeded demo.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const INSET = 24;
type App = Awaited<ReturnType<typeof open>>;
const launch = (width: number, height: number, place: string, entry = '../App.tsx') =>
  open(entry, {
    locale: 'zh-CN',
    width,
    height,
    network: 'live',
    platform: 'macos',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ place, chosen: true }) },
  });
/** The frame's gap over it: the inset, or what room there is over it when that is less. Centred sideways. */
function stands(app: App) {
  const around = app.layout('id:preview-around')!;
  const frame = app.layout('id:stage-frame')!;
  const slack = around.height - frame.height;
  const over = frame.y - around.y;
  expect(Math.abs(over - Math.min(INSET, slack))).toBeLessThan(1.5);
  expect(Math.abs(frame.x - around.x - (around.x + around.width - frame.x - frame.width))).toBeLessThan(1.5);
  return { over, slack };
}

for (const place of ['left', 'right'])
  test(`a landscape frame stands at the top, tabs ${place}`, async () => {
    const app = await launch(1440, 900, place);
    await app.waitFor('id:stage-frame', { timeout: 20000 });
    await app.wait(800);
    const { over, slack } = stands(app);
    // a tall panel: room to spare, all of it under the frame
    expect(slack).toBeGreaterThan(INSET * 2);
    expect(Math.round(over)).toBe(INSET);
  }, 60000);

test('a frame bound by the height stands where it did', async () => {
  // a wide, low window: the preview is wider than the frame can be at its height
  const app = await launch(3200, 760, 'left');
  await app.waitFor('id:stage-frame', { timeout: 20000 });
  await app.wait(800);
  const { over, slack } = stands(app);
  expect(slack).toBeLessThan(INSET);
  expect(over).toBeLessThan(INSET);
}, 60000);

test('a portrait frame', async () => {
  const app = await launch(1440, 900, 'left', './portrait-entry.tsx');
  await app.waitFor('id:stage-frame', { timeout: 20000 });
  await app.keyboard.press('f6');
  // the project is shared with the other tests: the composition goes again whatever happens
  try {
    await app.waitFor('id:tab-composition-tall-demo', { timeout: 15000 });
    await app.wait(1500);
    const frame = app.layout('id:stage-frame')!;
    expect(frame.height).toBeGreaterThan(frame.width);
    stands(app);
  } finally {
    await app.keyboard.press('f7');
    await app.wait(1500);
  }
}, 60000);
