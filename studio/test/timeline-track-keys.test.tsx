// A track's picked clip opens its keyframe rows (issue 2163, docs/decisions/timeline.md §7.4), on the web target: closed,
// a keyed clip shows its keyframe count at its bottom right, which opens its keyframed values; picked, its track's chevron opens its values under the track, with
// the same headers as a layer's; the title on the other track picked too opens its keyed values from its own chip; a box drawn across both
// tracks' rows picks the keyframes of both clips, which are copied and pasted at the playhead, and their curves open
// under the lanes. A layer on a track opens its nodes' values as groups under its own. Pictures land in out/studio-nsh/timeline-track-keys-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/tracks.tsx as compositions/tracks.tsx>`
// on its default port: nsh test --target web test/timeline-track-keys.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a track opens its picked clip's keyframe rows (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1500,
      colorScheme,
      network: 'live',
      storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'tracks');
    await app.waitFor('id:palette-row-composition:tracks', { timeout: 5000 });
    await app.press('id:palette-row-composition:tracks');
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-main/shot-a', { timeout: 10000 });
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');

    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    // closed: each keyed clip shows its keyframe count at its bottom right; nothing picked, no chevron on a track
    await app.waitFor('id:timeline-clip-keys-main/shot-a', { timeout: 5000 });
    expect(app.shows('id:timeline-clip-keys-titles/title')).toBe(true);
    expect(app.shows('id:timeline-clip-keys-main/shot-b')).toBe(false);
    expect(app.shows('id:timeline-open-main')).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`timeline-track-keys-closed-${colorScheme}`));
    // a clip's own chip picks it and opens its keyframed values under its track; pressed again, they close
    await app.press('id:timeline-clip-keys-main/shot-a');
    await app.waitFor('id:timeline-key-main/shot-a-scale-1', { timeout: 10000 });
    expect(app.shows('id:timeline-key-head-main/shot-a-x')).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`timeline-track-keys-chip-${colorScheme}`));
    await app.press('id:timeline-clip-keys-main/shot-a');
    await app.waitUntil(() => !app.shows('id:timeline-key-main/shot-a-scale-1'), { timeout: 5000 });

    // picked, its track gets the chevron and the keyframe chip, with the clip's name; the chevron opens its values
    await app.drag('id:timeline-clip-main/shot-a', { x: 0, y: 0 });
    await app.waitFor('id:timeline-open-main', { timeout: 3000 });
    expect(app.shows('id:timeline-keys-main')).toBe(true);
    expect(app.shows('id:timeline-track-clip-main')).toBe(true);
    await app.press('id:timeline-open-main');
    await app.waitFor('id:timeline-key-head-main/shot-a-scale', { timeout: 10000 });
    await app.waitFor('id:timeline-key-main/shot-a-scale-1', { timeout: 5000 });
    // a value's diamond writes a keyframe on the clip, at the playhead
    const ruler = app.layout('id:timeline-ruler')!;
    await app.drag('id:timeline-ruler', { x: -ruler.width * 0.35 });
    await app.press('id:timeline-key-toggle-main/shot-a-x');
    await app.waitFor('id:timeline-key-main/shot-a-x-0', { timeout: 10000 });
    await app.wait(400);
    await app.screenshot(out(`timeline-track-keys-open-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:timeline-key-main/shot-a-x-0'), { timeout: 5000 });

    // the title picked too, by a box from the main track's gap over both clips: its track opens its own values
    const lane = app.layout('id:timeline-row-main')!;
    const titles = app.layout('id:timeline-row-titles')!;
    await app.drag('id:timeline-row-main', { x: -lane.width * 0.25, y: titles.y - lane.y });
    await app.waitFor('id:timeline-open-titles', { timeout: 3000 });
    // the title's own keyframe chip opens its keyed values
    await app.press('id:timeline-clip-keys-titles/title');
    await app.waitFor('id:timeline-key-titles/title-opacity-1', { timeout: 10000 });

    // a box across both tracks' rows picks the keyframes of both clips: the pick toolbar carries them
    const from = app.layout('id:timeline-key-lane-main/shot-a-scale')!;
    const to = app.layout('id:timeline-key-lane-titles/title-opacity')!;
    await app.drag('id:timeline-key-lane-main/shot-a-scale', { x: -from.width / 2 - 12, y: to.y - from.y - 4 });
    await app.waitFor('id:timeline-key-delete', { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`timeline-track-keys-boxed-${colorScheme}`));

    // their curves open under the lanes
    await app.press('id:timeline-key-curve');
    await app.waitFor('id:timeline-curves', { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`timeline-track-keys-curves-${colorScheme}`));

    // copied, then pasted at the playhead a little later (0.2 s, the earliest copied there): each clip gets its own
    // copies, inside it
    await app.press('id:timeline-key-copy');
    await app.drag('id:timeline-ruler', { x: -ruler.width * 0.48 });
    await app.keyboard.press('mod+v');
    await app.waitFor('id:timeline-key-main/shot-a-scale-3', { timeout: 10000 });
    await app.waitFor('id:timeline-key-titles/title-opacity-3', { timeout: 10000 });
    await app.wait(400);
    await app.screenshot(out(`timeline-track-keys-pasted-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:timeline-key-main/shot-a-scale-3'), { timeout: 5000 });

    // the card picked on the title's track, still open on its keyframed values: its glow's keyframes are a group of
    // their own under the card's values, open
    for (const c of ['titles/title-opacity', 'main/shot-a-scale'])
      if (app.shows(`id:timeline-curve-close-${c}`)) await app.press(`id:timeline-curve-close-${c}`);
    await app.waitUntil(() => !app.shows('id:timeline-curves'), { timeout: 3000 });
    await app.drag('id:timeline-clip-titles/card', { x: 0, y: 0 });
    await app.waitFor('id:timeline-node-titles/card/card-glow', { timeout: 10000 });
    await app.waitFor('id:timeline-key-titles/card/card-glow-radius-1', { timeout: 10000 });
    expect(app.shows('id:timeline-node-titles/card/plate')).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`timeline-track-keys-node-keyed-${colorScheme}`));
    // opened on every value: each node with values is a group, closed until pressed
    await app.press('id:timeline-open-titles');
    await app.waitFor('id:timeline-node-titles/card/plate', { timeout: 10000 });
    await app.waitUntil(() => !app.shows('id:timeline-key-head-titles/card/card-glow-radius'), { timeout: 5000 });
    await app.press('id:timeline-node-titles/card/card-glow');
    await app.waitFor('id:timeline-key-head-titles/card/card-glow-opacity', { timeout: 5000 });
    // a node's value is keyed where it is written, on the clip's clock
    await app.drag('id:timeline-ruler', { x: ruler.width * 0.4 });
    await app.press('id:timeline-key-toggle-titles/card/card-glow-opacity');
    await app.waitFor('id:timeline-key-titles/card/card-glow-opacity-0', { timeout: 10000 });
    await app.wait(400);
    await app.screenshot(out(`timeline-track-keys-node-all-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:timeline-key-titles/card/card-glow-opacity-0'), { timeout: 5000 });
  }, 180000);

// As in After Effects, a keyframe drags to before its clip starts: it stays there, drawn faded, and still shapes the
// value the clip shows. A wide window, so the pick toolbar, floated where the clip's chip was pressed, clears its keys.
for (const colorScheme of ['light', 'dark'] as const)
  test(`a clip's keyframe drags to before it starts (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 2400,
      height: 1200,
      colorScheme,
      network: 'live',
      storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'tracks');
    await app.waitFor('id:palette-row-composition:tracks', { timeout: 5000 });
    await app.press('id:palette-row-composition:tracks');
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-keys-titles/title', { timeout: 10000 });
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    await app.press('id:timeline-clip-keys-titles/title');
    await app.waitFor('id:timeline-key-titles/title-opacity-1', { timeout: 10000 });
    const k0 = app.layout('id:timeline-key-titles/title-opacity-0')!;
    const k1 = app.layout('id:timeline-key-titles/title-opacity-1')!;
    const clip = app.layout('id:timeline-clip-titles/title')!;
    await app.drag('id:timeline-key-titles/title-opacity-0', { x: -(k1.x - k0.x) });
    await app.waitUntil(() => app.layout('id:timeline-key-titles/title-opacity-0')!.x + k0.width / 2 < clip.x - 4, { timeout: 10000 });
    // let go of it: drawn faded out there
    await app.press('id:pick-close');
    await app.wait(600);
    await app.screenshot(out(`timeline-track-keys-outside-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => Math.abs(app.layout('id:timeline-key-titles/title-opacity-0')!.x - k0.x) < 2, { timeout: 10000 });
  }, 180000);
