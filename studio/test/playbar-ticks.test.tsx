// Where something was said, on the play bar (the feedback bar): rows over the track shaped as the keyframe row (h-7), a
// dot for each comment and good / bad mark of the composition shown that still waits, a bar for a stretch; what
// overlaps stacks in a second row, and more than that at one place is one chip with their count, which opens their list. Pressing an icon (or a row of that list) takes the
// playhead there and opens it on the preview, with its thread, and the icon grows into an island to where its stretch
// ends, naming the elements it is about; pressing the island closes it. nsh test --target web test/playbar-ticks.test.tsx, against a freshly seeded demo
// (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { quiet } from './place';
import { said } from './said';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
// the seeded teaser's comment on the title (0 – 2.67 s), and at 2.2 s a bad mark and a comment, side by side
const NOTE = 'label:标题出现太慢';
const MARK = 'label:标题停太久，最后半秒画面是死的';
const SAID = 'label:标题停太久，最后半秒画面是死的，提前接下一个动作';

for (const colorScheme of ['light', 'dark'] as const)
  test(`the play bar's row of what was said: icons, a stretch, a cluster, and an icon opens it (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1920,
      height: 1080,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.waitFor(`id:playbar-ticks >> ${NOTE}`, { timeout: 5000 });
    // a row of its own over the bar, not over the track: the bar keeps its whole height to scrub
    const bar = app.layout('id:playbar')!;
    const row = app.layout('id:playbar-ticks')!;
    // (the slider is 44 pt in its 40 pt row, so it reaches 2 pt over the row's top; the row sits on that row)
    expect(row.y + row.height).toBeLessThanOrEqual(bar.y + 2);
    expect(row.x).toBe(bar.x);
    expect(row.width).toBe(bar.width);
    // a stretch is a bar a finger or a pointer takes (24 pt high), its icon centred on its moment, to its end (2.67 s)
    const icon = app.layout(`id:playbar-ticks >> ${NOTE}`)!;
    expect(icon.height).toBeGreaterThanOrEqual(24);
    expect(Math.abs(icon.x + 12 - bar.x)).toBeLessThanOrEqual(1);
    expect(icon.width).toBeGreaterThan(bar.width * 0.15);
    expect(app.shows('id:playbar-ticks >> id:tick-span')).toBe(true);
    // what overlaps it stacks in a second row, each as high as the keyframe row, the bar in the first one's middle
    expect(row.height).toBe(56);
    expect(Math.abs(icon.y + icon.height / 2 - (row.y + 14))).toBeLessThanOrEqual(1);
    // pointing at it lights its stretch on the ruler when the timeline is open, and nothing once the pointer leaves
    await app.hover(`id:playbar-ticks >> ${NOTE}`);
    await app.wait(300);
    await app.screenshot(out(`playbar-ticks-lit-${colorScheme}`));
    // the mark and the comment at 2.2 s, in the second row: one chip saying there are two, neither icon on its own
    expect(app.shows('id:playbar-ticks >> id:tick-cluster')).toBe(true);
    expect(app.shows(`id:playbar-ticks >> ${SAID}`)).toBe(false);
    await app.wait(300);
    await app.screenshot(out(`playbar-ticks-${colorScheme}`));
    // a pause over the bar says how time moves in the preview
    await app.hover('id:playbar');
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('拖动进度条，或在画面外的空白处按住左右拖动')), { timeout: 3000 });
    await app.screenshot(out(`playbar-hint-${colorScheme}`));

    // the playhead elsewhere first, so the press is seen to move it
    await quiet(app);
    await app.clear('id:clock');
    await app.type('id:clock', '5');
    await app.submit('id:clock');
    await app.press(`id:playbar-ticks >> ${NOTE}`);
    await app.waitFor('id:said-card >> id:note-focus', { timeout: 5000 });
    // on the preview, above the play bar and its row, not in a panel
    const card = app.layout('id:said-card')!;
    expect(card.y + card.height).toBeLessThanOrEqual(app.layout('id:playbar-ticks')!.y);
    await app.waitUntil(() => parseFloat(app.value('id:clock') ?? '9') < 0.05, { timeout: 3000 });
    // its icon is now an island from its moment to the end of its stretch (2.67 s of the teaser), naming it
    const island = app.layout(`id:playbar-ticks >> ${NOTE}`)!;
    expect(Math.abs(island.x - bar.x)).toBeLessThanOrEqual(1);
    expect(island.width).toBeGreaterThan(bar.width * 0.15);
    expect(app.shows('id:playbar-ticks >> id:tick-island-words')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`playbar-ticks-open-${colorScheme}`));
    // pressed, the island closes the card and is an icon again
    await app.press(`id:playbar-ticks >> ${NOTE}`);
    await app.waitUntil(() => !app.shows('id:said-card'), { timeout: 3000 });
    expect(app.shows('id:playbar-ticks >> id:tick-island-words')).toBe(false);

    // the chip opens the list of what was said there; a row opens it as its icon would, and the list closes
    expect(await said(app, SAID.slice('label:'.length))).toBe(`id:tick-cluster-list >> ${SAID}`);
    expect(app.shows(`id:tick-cluster-list >> ${MARK}`)).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`playbar-ticks-cluster-${colorScheme}`));
    await app.press(`id:tick-cluster-list >> ${SAID}`);
    await app.waitFor('id:said-card >> id:note-focus', { timeout: 5000 });
    await app.waitUntil(() => !app.shows('id:tick-cluster-list'), { timeout: 3000 });
    await app.waitFor(`id:said-card >> text:${SAID.slice('label:'.length)}`, { timeout: 3000 });
    await app.waitUntil(() => app.value('id:clock') === '0:02.20', { timeout: 3000 });
    await app.press('id:said-close');
    await app.waitUntil(() => !app.shows('id:said-card'), { timeout: 3000 });
  }, 60000);
