// A composition in TSX on the timeline, as After Effects lays a layer row out (#1814): each row in its kind's colour
// (ui/labels.ts TAG_KIND: a text, a shape, a group drawn neutral), rows 4 px apart, the state switches (eye, solo,
// lock, mute) in columns at the row's left before its type icon and name, the 3D, motion blur and parent switches
// right-aligned in columns under heads that name them (the search field moved up into the panel header, the magnet
// and the add button to its right end), and none of those on a group, a folder of rows whose bar, open or folded, carries its
// members' spans in their colours and folds or opens on a double press. The bottom bar zooms and scrolls time and
// hides the switch columns (#1827). Pictures land in out/studio-nsh/timeline-*.png.
// Against `moga serve --project <a copy of examples/sample converted with convert_project>` on its default port:
// nsh test --target web test/timeline-kinds.test.tsx
import { expect, open, test } from 'nsh/test';
// MOGA's own keys on track compositions, which these steps press (剪映's are the default)
const MOGA_KEYS = JSON.stringify({ tracks: 'moga' });

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a TSX composition's rows: kinds' colours, switches at the left, a folder with its members (${colorScheme})`, async () => {
    const app = await open('./timeline-kinds-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1500,
      colorScheme,
      network: 'live',
      storage: {
        'moga.keys.presets': MOGA_KEYS,
        'moga.server': SERVER,
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.timeline.columns': JSON.stringify({ off: true, solo: true, locked: true, muted: true, sync: true, depth: true, blur: true, parent: true }),
      },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('f6');
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-head-row-mk', { timeout: 15000 });
    await app.wait(800);
    await app.screenshot(out(`timeline-kinds-${colorScheme}`));

    // the state switches come first, then the type icon and the name
    const eye = app.layout('id:timeline-off-word')!;
    const type = app.layout('id:timeline-type-word')!;
    const name = app.layout('id:timeline-name-word')!;
    expect(eye.x).toBeLessThan(type.x);
    expect(type.x).toBeLessThan(name.x);
    // every row's eye in one column, and the 3D, blur and parent switches right-aligned in theirs
    expect(Math.abs(app.layout('id:timeline-off-url')!.x - eye.x)).toBeLessThan(1);
    const parentX = (id: string) => app.layout(`id:timeline-parent-${id}`)!.x;
    expect(Math.abs(parentX('word') - parentX('tile'))).toBeLessThan(1);
    // the column heads over the row headers line up with the switches; the search field is in the panel header, above them
    expect(Math.abs(app.layout('id:timeline-col-off')!.x - eye.x)).toBeLessThan(1);
    expect(Math.abs(app.layout('id:timeline-col-parent')!.x - parentX('word'))).toBeLessThan(1);
    expect(app.layout('id:timeline-search')!.y).toBeLessThan(app.layout('id:timeline-col-off')!.y);
    expect(app.layout('id:timeline-snap')!.x).toBeGreaterThan(app.layout('id:timeline-search')!.x);
    // rows apart: a clip is shorter than the row it is on
    const row = app.layout('id:timeline-row-word')!;
    const clip = app.layout('id:timeline-clip-word')!;
    expect(row.height - clip.height).toBeGreaterThanOrEqual(3);

    // a group is a folder: no 3D, blur or parent switch, its members' spans along its bar
    expect(app.layout('id:timeline-parent-mk')).toBeNull();
    expect(app.layout('id:timeline-folder-stripe-mk/shape')).not.toBeNull();
    // a double press on its bar opens it, and again folds it; its stripes stay either way
    await app.drag('id:timeline-clip-mk', { x: 0, y: 0 });
    await app.drag('id:timeline-clip-mk', { x: 0, y: 0 });
    await app.waitFor('id:timeline-head-row-mk/shape', { timeout: 5000 });
    expect(app.layout('id:timeline-folder-stripe-mk/shape')).not.toBeNull();
    await app.screenshot(out(`timeline-kinds-open-${colorScheme}`));
    await app.drag('id:timeline-clip-mk', { x: 0, y: 0 });
    await app.drag('id:timeline-clip-mk', { x: 0, y: 0 });
    await app.waitUntil(() => app.layout('id:timeline-head-row-mk/shape') === null, { timeout: 5000 });

    // the bottom bar (#1827): fitted, the lanes show the whole composition, nothing to scroll
    expect(app.layout('id:timeline-time-thumb')).toBeNull();
    const lanes = app.layout('id:timeline-lanes-window')!;
    const wide = app.layout('id:timeline-clip-word')!.width;
    // zoomed in twice, a clip is four times as wide, and the scrollbar's thumb a quarter of its track
    await app.press('id:timeline-zoom-in');
    await app.press('id:timeline-zoom-in');
    await app.waitFor('id:timeline-time-thumb', { timeout: 5000 });
    expect(Math.abs(app.layout('id:timeline-clip-word')!.width - wide * 4)).toBeLessThan(2);
    const bar = app.layout('id:timeline-time-scroll')!;
    expect(Math.abs(app.layout('id:timeline-time-thumb')!.width - bar.width / 4)).toBeLessThan(2);
    // the lanes, the ruler and the playhead move together: a press on the ruler puts the playhead there, its line under
    // the ruler's head
    await app.drag('id:timeline-ruler-area', { x: 0, y: 0 });
    await app.waitFor('id:timeline-playhead', { timeout: 5000 });
    const head = () => app.layout('id:timeline-playhead-head')!;
    const line = () => app.layout('id:timeline-playhead');
    expect(Math.abs(head().x + head().width / 2 - line()!.x)).toBeLessThan(2);
    // the thumb dragged to the end shows the composition's end: the lanes' content ends where their window does
    await app.drag('id:timeline-time-thumb', { x: bar.width, y: 0 });
    await app.wait(200);
    const thumb = app.layout('id:timeline-time-thumb')!;
    expect(Math.abs(thumb.x + thumb.width - (bar.x + bar.width))).toBeLessThan(2);
    const content = app.layout('id:timeline-lanes')!;
    expect(Math.abs(content.x + content.width - (lanes.x + lanes.width))).toBeLessThan(2);
    await app.screenshot(out(`timeline-zoom-${colorScheme}`));
    // fit: back to the whole composition
    await app.press('id:timeline-zoom-fit');
    await app.waitUntil(() => app.layout('id:timeline-time-thumb') === null, { timeout: 5000 });
    expect(Math.abs(app.layout('id:timeline-clip-word')!.width - wide)).toBeLessThan(1);

    // the keys: = zooms in, \ fits (the wheel's rules are in test/timeline-zoom.test.ts: the web runner turns no wheel)
    await app.keyboard.press('=');
    await app.waitFor('id:timeline-time-thumb', { timeout: 5000 });
    expect(Math.abs(app.layout('id:timeline-clip-word')!.width - wide * 2)).toBeLessThan(2);
    await app.keyboard.press('\\');
    await app.waitUntil(() => app.layout('id:timeline-time-thumb') === null, { timeout: 5000 });

    // the column lists: each column ticks on and off by itself, with its head (the stage's notice that the GPU engine is
    // missing here goes first: it lies over the bar's left end)
    if (app.layout('id:error-notice-close')) await app.press('id:error-notice-close');
    await app.press('id:timeline-columns-states');
    await app.waitFor('id:timeline-columns-states-list', { timeout: 5000 });
    await app.press('id:timeline-column-solo');
    await app.waitUntil(() => app.layout('id:timeline-solo-word') === null, { timeout: 5000 });
    expect(app.layout('id:timeline-col-solo')).toBeNull();
    // the others stay, and the list stays open for the next tick
    expect(app.layout('id:timeline-off-word')).not.toBeNull();
    await app.press('id:timeline-column-locked');
    await app.waitUntil(() => app.layout('id:timeline-locked-word') === null, { timeout: 5000 });
    await app.keyboard.press('escape');
    await app.press('id:timeline-columns-props');
    await app.waitFor('id:timeline-columns-props-list', { timeout: 5000 });
    await app.press('id:timeline-column-depth');
    await app.press('id:timeline-column-parent');
    await app.waitUntil(() => app.layout('id:timeline-parent-word') === null, { timeout: 5000 });
    expect(app.layout('id:timeline-blur-word')).not.toBeNull();
    await app.screenshot(out(`timeline-columns-${colorScheme}`));
    await app.keyboard.press('escape');
  });
