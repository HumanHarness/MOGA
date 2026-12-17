// The timeline panel on the web target: opened from the rail, it shows the open composition's rows (its layers here,
// top first) with their clips; a clip's end dragged left trims it, written once when let go, and the clip stays as
// short once the rows are read again; its head trims the same way; a row's eye turns it off, and a drag down its lock column locks every row it passes; the search filters rows;
// its type icon picks a label colour; its menu renames it, and a long name is cut in the middle; a press on the time
// ruler moves the playhead, caught by whole seconds while the magnet is on; its chevron opens its keyframe rows, whose toggle puts a keyframe in and whose number field sets it, and the keyframe chip
// then opens that value alone; its diamond dragged moves it, and Delete takes it out;
// its name picks all its keyframes, and the pick toolbar carries the picked keyframes' ease, curves, copy and delete. Pictures land in out/studio-nsh/timeline-panel-*.png.
// Against a running `moga serve` on its default port with the seeded demo (node scripts/studio-seed.ts), whose `teaser`
// is open (each test undoes its trim): nsh test --target web test/timeline-panel.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`trim a clip's end on the timeline panel (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.timeline.columns': JSON.stringify({ off: true, solo: true, locked: true, muted: true, sync: true, depth: true, blur: true, parent: true }),
      },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-intro', { timeout: 10000 });
    await app.wait(600);
    await app.screenshot(out(`timeline-panel-${colorScheme}`));

    const before = app.layout('id:timeline-clip-intro')!;
    await app.drag('id:timeline-tail-intro', { x: -before.width / 2 });
    await app.wait(2000);
    const after = app.layout('id:timeline-clip-intro')!;
    // about half as long, from where it started
    expect(Math.abs(after.x - before.x)).toBeLessThan(2);
    expect(Math.abs(after.width - before.width / 2)).toBeLessThan(12);
    await app.screenshot(out(`timeline-panel-trimmed-${colorScheme}`));

    // a step of the history like any edit: undone, the clip is as long as it was
    await app.keyboard.press('mod+z');
    await app.wait(2000);
    expect(Math.abs(app.layout('id:timeline-clip-intro')!.width - before.width)).toBeLessThan(2);

    // its head dragged right: it starts later and still ends where it did
    await app.drag('id:timeline-head-intro', { x: before.width / 4 });
    await app.wait(2000);
    const late = app.layout('id:timeline-clip-intro')!;
    expect(Math.abs(late.x - (before.x + before.width / 4))).toBeLessThan(8);
    expect(Math.abs(late.x + late.width - (before.x + before.width))).toBeLessThan(2);
    await app.screenshot(out(`timeline-panel-head-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.wait(2000);

    // the eye of its row header turns it off in the composition (renders keep it), and on again
    await app.press('id:timeline-off-intro');
    await app.wait(1500);
    await app.screenshot(out(`timeline-panel-off-${colorScheme}`));
    await app.waitFor('id:timeline-off-intro', { timeout: 5000 });
    await app.press('id:timeline-off-intro');
    await app.wait(1500);

    // a drag down the lock column from intro to endcard locks every row it passes (their trim grips go), one change
    await app.wait(1000);
    const dy = app.layout('id:timeline-head-row-endcard')!.y - app.layout('id:timeline-head-row-intro')!.y;
    await app.drag('id:timeline-locked-col-intro', { x: 0, y: dy });
    await app.wait(2000);
    expect(app.layout('id:timeline-tail-intro')).toBeNull();
    expect(app.layout('id:timeline-tail-team')).toBeNull();
    expect(app.layout('id:timeline-tail-endcard')).toBeNull();
    await app.screenshot(out(`timeline-panel-swept-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.wait(2000);
    expect(app.layout('id:timeline-tail-intro')).not.toBeNull();
    expect(app.layout('id:timeline-tail-endcard')).not.toBeNull();

    // the search field leaves the rows whose name has what it holds
    expect(app.layout('id:timeline-head-row-team')).not.toBeNull();
    await app.type('id:timeline-search', 'intro');
    await app.wait(600);
    expect(app.layout('id:timeline-head-row-team')).toBeNull();
    expect(app.layout('id:timeline-head-row-intro')).not.toBeNull();
    await app.screenshot(out(`timeline-panel-search-${colorScheme}`));

    // its type icon pressed: the eight labels to pick from; one picked colours its icon and its clip
    await app.press('id:timeline-type-intro');
    await app.waitFor('id:timeline-labels-intro', { timeout: 5000 });
    await app.screenshot(out(`timeline-panel-labels-${colorScheme}`));
    await app.press('id:timeline-label-red-intro');
    await app.wait(1500);
    expect(app.layout('id:timeline-labels-intro')).toBeNull();
    await app.screenshot(out(`timeline-panel-red-${colorScheme}`));
    await app.press('id:timeline-type-intro');
    await app.waitFor('id:timeline-label-reset-intro', { timeout: 5000 });
    await app.press('id:timeline-label-reset-intro');
    await app.wait(1500);

    // its name pressed twice (or its menu's 重命名): renamed in place, Enter keeps it; a name longer than its header is cut in the middle
    const long = 'intro-title-card-with-a-rather-long-name-take-03.mp4';
    // (in the panel's scroll view a test's press takes longer than a double press may: the row's menu renames as well)
    await app.rightClick('id:timeline-head-row-intro');
    await app.wait(400);
    await app.press('id:menu-timeline-rename-intro');
    await app.waitFor('id:timeline-rename-intro', { timeout: 5000 });
    await app.type('id:timeline-rename-intro', long);
    await app.keyboard.press('Enter');
    await app.wait(2000);
    expect(app.layout('id:timeline-rename-intro')).toBeNull();
    const cut = app.texts().find((t) => t.startsWith('intro-') && t.includes('…') && t.length > 8);
    expect(cut).toBeDefined();
    expect(cut!.endsWith('.mp4')).toBe(true);
    await app.screenshot(out(`timeline-panel-renamed-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.wait(1500);

    // a press on the time ruler puts the playhead (its head and its line) on the frame under the pointer
    const ruler = app.layout('id:timeline-ruler')!;
    await app.drag('id:timeline-ruler', { x: 1 });
    await app.wait(600);
    const line = app.layout('id:timeline-playhead')!;
    expect(Math.abs(line.x - (ruler.x + ruler.width / 2))).toBeLessThan(ruler.width / 50);
    expect(app.layout('id:timeline-cache-bar')).not.toBeNull();
    // its head, a cap and a pentagon, centred on the line
    const head = app.layout('id:timeline-playhead-head')!;
    expect(Math.abs(head.x + head.width / 2 - line.x)).toBeLessThan(2);
    await app.screenshot(out(`timeline-panel-ruler-${colorScheme}`));

    // with the magnet on, the playhead dragged a few points past 0:02 is caught there; off, it stays where let go
    const at2 = (2 / 10.7) * ruler.width + 4 - ruler.width / 2;
    await app.drag('id:timeline-ruler', { x: at2 });
    await app.wait(400);
    const caught = app.layout('id:timeline-playhead')!.x;
    await app.press('id:timeline-snap');
    await app.drag('id:timeline-ruler', { x: at2 });
    await app.wait(400);
    const free = app.layout('id:timeline-playhead')!.x;
    expect(Math.abs(free - caught)).toBeGreaterThan(1);
    expect(Math.abs(free - caught)).toBeLessThan(9);
    await app.press('id:timeline-snap');

    // its chevron opens a keyframe row per value; the toggle puts a keyframe in at the playhead, and the keyframe chip
    // then counts it and opens that value alone (the playhead in intro first, about 1 s)
    await app.drag('id:timeline-ruler', { x: -ruler.width * 0.4 });
    await app.press('id:timeline-open-intro');
    await app.waitFor('id:timeline-key-head-intro-scale', { timeout: 10000 });
    expect(app.layout('id:timeline-keys-intro')).toBeNull();
    await app.press('id:timeline-key-toggle-intro-scale');
    await app.waitFor('id:timeline-keys-intro', { timeout: 10000 });
    await app.wait(1000);
    // its number field typed into: the keyframe at the playhead takes the value
    await app.press('id:timeline-key-value-intro-scale');
    await app.waitFor('id:timeline-key-value-intro-scale-input', { timeout: 3000 });
    for (let i = 0; i < 6; i++) await app.keyboard.press('backspace');
    await app.type('id:timeline-key-value-intro-scale-input', '1.5');
    await app.submit('id:timeline-key-value-intro-scale-input');
    await app.wait(2000);
    expect(app.texts().some((t) => /^1\.50?$/.test(t))).toBe(true);
    await app.screenshot(out(`timeline-panel-keys-${colorScheme}`));
    await app.press('id:timeline-keys-intro');
    await app.wait(600);
    expect(app.layout('id:timeline-key-head-intro-scale')).not.toBeNull();
    expect(app.layout('id:timeline-key-head-intro-x')).toBeNull();
    await app.screenshot(out(`timeline-panel-chip-${colorScheme}`));
    // its diamond dragged picks it and moves it by whole frames, written once; Delete then takes it out
    const k0 = app.layout('id:timeline-key-intro-scale-0')!;
    await app.drag('id:timeline-key-intro-scale-0', { x: 60 });
    await app.wait(2000);
    const k1 = app.layout('id:timeline-key-intro-scale-0')!;
    expect(Math.abs(k1.x - k0.x - 60)).toBeLessThan(12);
    await app.screenshot(out(`timeline-panel-key-moved-${colorScheme}`));
    await app.keyboard.press('backspace');
    await app.wait(2000);
    expect(app.layout('id:timeline-key-intro-scale-0')).toBeNull();
    // back, and a second keyframe at the playhead: the value's name picks both, the pick toolbar carries their actions, and its
    // delete takes both out
    await app.keyboard.press('mod+z');
    await app.wait(1500);
    await app.press('id:timeline-key-toggle-intro-scale');
    await app.waitFor('id:timeline-key-intro-scale-1', { timeout: 10000 });
    expect(app.layout('id:timeline-key-delete')).toBeNull();
    await app.press('id:timeline-key-name-intro-scale');
    await app.waitFor('id:timeline-key-delete', { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`timeline-panel-key-toolbar-${colorScheme}`));
    await app.press('id:timeline-key-delete');
    await app.wait(2000);
    expect(app.layout('id:timeline-key-intro-scale-0')).toBeNull();
    // back again, nothing picked: a box drawn from the lane's empty middle across both keyframes picks them
    await app.keyboard.press('mod+z');
    await app.waitFor('id:timeline-key-intro-scale-1', { timeout: 10000 });
    expect(app.layout('id:timeline-key-delete')).toBeNull();
    const lane = app.layout('id:timeline-key-lane-intro-scale')!;
    const ks = [app.layout('id:timeline-key-intro-scale-0')!, app.layout('id:timeline-key-intro-scale-1')!].map((k) => k.x + k.width / 2);
    const mid = lane.x + lane.width / 2;
    expect(ks.every((k) => Math.abs(k - mid) > 16)).toBe(true);
    const far = ks.every((k) => k < mid) ? Math.min(...ks) - 12 : Math.max(...ks) + 12;
    await app.drag('id:timeline-key-lane-intro-scale', { x: far - mid, y: lane.height / 2 + 4 });
    await app.waitFor('id:timeline-key-delete', { timeout: 3000 });
    expect(app.layout('id:timeline-key-box')).toBeNull();
    await app.wait(400);
    await app.screenshot(out(`timeline-panel-key-box-${colorScheme}`));
    // the toolbar's curve opens the curve area under the lanes on Scale (intro picked), each keyframe's point under its
    // diamond; its close shuts it again (the last value closed, the area goes)
    expect(app.layout('id:timeline-curves')).toBeNull();
    await app.press('id:timeline-key-curve');
    await app.waitFor('id:timeline-curve-intro-scale', { timeout: 5000 });
    await app.waitFor('id:curve-point-0', { timeout: 5000 });
    await app.wait(600);
    for (const i of [0, 1]) {
      const d = app.layout(`id:timeline-key-intro-scale-${i}`)!;
      expect(Math.abs(app.layout(`id:curve-point-${i}`)!.x - (d.x + d.width / 2))).toBeLessThan(2);
    }
    await app.screenshot(out(`timeline-panel-key-curve-${colorScheme}`));
    await app.press('id:timeline-curve-close-intro-scale');
    await app.wait(600);
    expect(app.layout('id:timeline-curves')).toBeNull();
    // the toolbar's copy, the playhead a little after them, and ⌘V pastes both there, picked; one undo takes them out
    await app.press('id:timeline-key-copy');
    const r = app.layout('id:timeline-ruler')!;
    const last = app.layout('id:timeline-key-intro-scale-1')!;
    await app.drag('id:timeline-ruler', { x: last.x + last.width / 2 + 30 - (r.x + r.width / 2) });
    await app.keyboard.press('mod+v');
    await app.waitFor('id:timeline-key-intro-scale-3', { timeout: 10000 });
    await app.wait(400);
    await app.screenshot(out(`timeline-panel-key-paste-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.wait(2000);
    expect(app.layout('id:timeline-key-intro-scale-2')).toBeNull();
    // resting on the first keyframe opens its popover; a value typed there is written on that keyframe, whatever the
    // playhead, and its delete takes that keyframe alone out
    expect(app.layout('id:timeline-key-popover')).toBeNull();
    await app.hover('id:timeline-key-intro-scale-1');
    await app.waitFor('id:timeline-key-pop-ease', { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`timeline-panel-key-popover-ease-${colorScheme}`));
    // the first keyframe has nothing to ease from: no ease
    await app.hover('id:timeline-key-intro-scale-0');
    await app.wait(1200);
    expect(app.layout('id:timeline-key-popover')).not.toBeNull();
    expect(app.layout('id:timeline-key-pop-ease')).toBeNull();
    await app.press('id:timeline-key-pop-value');
    await app.waitFor('id:timeline-key-pop-value-input', { timeout: 3000 });
    for (let i = 0; i < 6; i++) await app.keyboard.press('backspace');
    await app.type('id:timeline-key-pop-value-input', '2');
    await app.submit('id:timeline-key-pop-value-input');
    await app.wait(2000);
    expect(app.texts().some((t) => /^2(\.00?)?$/.test(t))).toBe(true);
    await app.screenshot(out(`timeline-panel-key-popover-${colorScheme}`));
    await app.press('id:timeline-key-pop-delete');
    await app.wait(2000);
    expect(app.layout('id:timeline-key-popover')).toBeNull();
    expect(app.layout('id:timeline-key-intro-scale-0')).not.toBeNull();
    expect(app.layout('id:timeline-key-intro-scale-1')).toBeNull();
    for (let i = 0; i < 6; i++) {
      await app.keyboard.press('mod+z');
      await app.wait(1500);
    }
    expect(app.layout('id:timeline-keys-intro')).toBeNull();
  }, 120000);
