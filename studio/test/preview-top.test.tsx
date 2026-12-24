// Where the frame stands in the preview: --space-5 under the header, level with the tab column's pin block, as far as
// the play controls stand from the panel's foot; --space-7 from the panel's side and from the column (room for a
// comment's tick at 0 s, which hangs past the track's start), while the column stands --space-5 from the panel's
// edge. The height left over goes under it, by the play bar. Bound by the height, it is centred sideways in that room.
// With the tabs down either side, a landscape and a portrait composition. nsh test --target web
// test/preview-top.test.tsx (the headless host keeps its window at 1440 × 900), against a seeded demo.
import { expect, test } from 'nsh/test';
import { open } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
/** The frame's margin over it, the tab column's from the panel's edge, the play controls' from its foot (--space-5). */
const INSET = 16;
/** The frame's margin at its sides, from the panel's edge and from the column (--space-7). */
const SIDE = 24;
type App = Awaited<ReturnType<typeof open>>;
const launch = (width: number, height: number, place: string, entry = '../App.tsx') =>
  open(entry, {
    locale: 'zh-CN',
    width,
    height,
    storage: { 'moga.settings': ZH, 'moga.tabs': JSON.stringify({ place, chosen: true }) },
  });
/** The frame, the pins, the header and the play bar are all laid out, and have come to rest. */
async function laid(app: App) {
  for (const id of ['stage-frame', 'pin-grid', 'header-preview', 'play']) await app.waitFor(`id:${id}`, { timeout: 20000 });
  await app.wait(800);
}
/** The frame's top is the pin block's; its gaps to what stands either side of it (the panel's edge, the column). */
function stands(app: App, place: string) {
  const panel = app.layout('id:panel-preview')!;
  const pins = app.layout('id:pin-grid')!;
  const frame = app.layout('id:stage-frame')!;
  const header = app.layout('id:header-preview')!;
  const play = app.layout('id:play')!;
  expect(Math.abs(frame.y - pins.y)).toBeLessThan(1.5);
  expect(Math.abs(frame.y - header.y - header.height - INSET)).toBeLessThan(1.5);
  // the play button: INSET over the panel's foot, its left edge under the frame's when the frame takes the width
  expect(Math.abs(panel.y + panel.height - play.y - play.height - INSET)).toBeLessThan(1.5);
  const leftEdge = place === 'left' ? pins.x + pins.width : panel.x;
  const rightEdge = place === 'left' ? panel.x + panel.width : pins.x;
  // the column stands INSET from the panel's edge on its own side
  if (place === 'left') expect(Math.abs(pins.x - panel.x - INSET)).toBeLessThan(1.5);
  else expect(Math.abs(panel.x + panel.width - pins.x - pins.width - INSET)).toBeLessThan(1.5);
  const left = frame.x - leftEdge;
  const right = rightEdge - frame.x - frame.width;
  // centred sideways, never nearer either side than SIDE
  expect(Math.abs(left - right)).toBeLessThan(1.5);
  expect(left).toBeGreaterThan(SIDE - 1.5);
  return { left, right };
}

for (const place of ['left', 'right'])
  test(`a landscape frame stands at the top, tabs ${place}`, async () => {
    const app = await launch(1440, 900, place);
    await laid(app);
    // a tall panel: the frame takes the width, SIDE from either side, and the height to spare goes under it
    const { left } = stands(app, place);
    expect(Math.abs(left - SIDE)).toBeLessThan(1.5);
    // the play bar's controls start under the frame's left edge
    expect(Math.abs(app.layout('id:play')!.x - app.layout('id:stage-frame')!.x)).toBeLessThan(1.5);
  }, 60000);

test('a frame bound by the height stands at the top, centred sideways', async () => {
  // a wide, low window: the preview is wider than the frame can be at its height
  const app = await launch(3200, 760, 'left');
  await laid(app);
  const { left } = stands(app, 'left');
  expect(left).toBeGreaterThan(SIDE * 2);
}, 60000);

test('a portrait frame', async () => {
  const app = await launch(1440, 900, 'left', './portrait-entry.tsx');
  await app.waitFor('id:stage-frame', { timeout: 20000 });
  await app.keyboard.press('f6');
  // the project is shared with the other tests: the composition goes again whatever happens
  try {
    await app.waitFor('id:tab-tsx-compositions/tall-demo.tsx', { timeout: 15000 });
    await app.wait(1500);
    const frame = app.layout('id:stage-frame')!;
    expect(frame.height).toBeGreaterThan(frame.width);
    stands(app, 'left');
  } finally {
    await app.keyboard.press('f7');
    await app.wait(1500);
  }
}, 60000);
