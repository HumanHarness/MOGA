// What sits next to a pick, offered on the selection toolbar: circle part of the frame, and the toolbar's 附近 row lists
// the elements drawn nearest to what was circled, with no hover first (a touch screen has none); hovering one outlines
// it on the preview, pressing it adds it to the pick, and its chip moves up to 已选 (test/selection-model.test.tsx
// takes it out again). There is no timeline panel: a saved layout that had one opens
// without it.
// nsh test --target web test/nearby.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts, with or without
// --nested: the test opens the teaser itself rather than counting on it being the first composition).
import { expect, open, test } from 'nsh/test';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const INTRO = ['kicker', 'headline', 'sub', 'rec', 'frame-tl', 'frame-br', 'intro-glow', 'intro-shade', 'vignette', 'intro-footage', 'intro-grain'];
const stack = (id: string, ...tabs: string[]) => ({ t: 'stack', id, tabs });
// the layout every desktop window started with before: the preview over the timeline
const saved = {
  layout: {
    t: 'split',
    id: 'root',
    axis: 'row',
    kids: [stack('a', 'chat'), { t: 'split', id: 'main', axis: 'col', kids: [stack('b', 'preview'), stack('c', 'timeline')] }],
  },
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`the toolbar offers what is next to a pick, and adds it (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': JSON.stringify(saved) },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.waitUntil(() => !app.shows('id:notice-text'), { timeout: 10000 });
    // no timeline: not on the rail, not in the layout
    expect(app.shows('id:rail-timeline')).toBe(false);
    expect(app.shows('id:ruler')).toBe(false);
    // the teaser, whichever composition the project opens on (--nested adds ones that sort before it)
    await app.keyboard.press('mod+k');
    await app.waitFor('id:palette', { timeout: 3000 });
    await app.type('id:palette-input', 'teaser');
    await app.waitFor('id:palette-row-composition:teaser', { timeout: 5000 });
    await app.press('id:palette-row-composition:teaser');
    await app.waitFor('id:tab-composition-teaser', { timeout: 5000 });
    // its own timeline is in (its intro listed in the tab column), so a time set now is not reset by the load
    await app.waitFor('id:element-row-intro', { timeout: 20000 });
    await app.wait(1000);
    // the intro's title, where the kicker, headline and sub sit together
    await app.clear('id:clock');
    await app.type('id:clock', '1.2');
    await app.submit('id:clock');
    await app.wait(400);
    await app.drag('id:inspector', { x: 60, y: 40 });
    await openWords(app, 5000);
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await app.waitFor('id:toolbar-cards', { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`nearby-${colorScheme}`));
    // one row of cards that scrolls sideways inside the toolbar, each as tall as the next: a long name is cut short on
    // its card (the seed names rec in Chinese and frame-tl in English), each card shows its element as drawn on this
    // frame, and a text's card says its words
    const bar = app.layout('id:toolbar-cards')!;
    expect(bar.x + bar.width).toBeLessThanOrEqual(app.layout('id:selection-toolbar')!.x + app.layout('id:selection-toolbar')!.width);
    const heights = new Set<number>();
    for (const [id, name] of [
      ['rec', '录制标记：左上角一闪一闪的红点和 REC 字样'],
      ['frame-tl', 'Top-left corner bracket that frames the opening title card'],
    ] as const) {
      await app.waitFor(`id:toolbar-nearby-${id}`, { timeout: 5000 });
      expect(app.shows(`id:toolbar-nearby-${id} >> text:${name}`)).toBe(true);
      await app.waitFor(`id:toolbar-card-picture-${id}`, { timeout: 8000 });
      const card = app.layout(`id:toolbar-nearby-${id}`)!;
      heights.add(Math.round(card.height));
      expect(card.y).toBeGreaterThanOrEqual(bar.y - 1);
      expect(card.y + card.height).toBeLessThanOrEqual(bar.y + bar.height + 1);
    }
    expect(heights.size).toBe(1);
    await app.wait(400);
    await app.screenshot(out(`nearby-cards-${colorScheme}`));
    await app.waitFor('id:toolbar-cards >> text:Team of Bots', { timeout: 5000 });
    // one of the intro's elements is offered: outlined while hovered, then added
    const id = INTRO.find((c) => app.shows(`id:toolbar-nearby-${c}`));
    expect(id).toBeTruthy();
    await app.hover(`id:toolbar-nearby-${id}`);
    await app.waitFor('id:hovered-box', { timeout: 3000 });
    await app.screenshot(out(`nearby-hover-${colorScheme}`));
    const circled = INTRO.filter((c) => app.shows(`id:region-now-${c}`));
    await app.press(`id:toolbar-nearby-${id}`);
    await app.waitFor(`id:picked-box-${id}`, { timeout: 5000 });
    // it is picked now with what was circled, and its card is told apart by its background
    for (const c of circled) expect(app.shows(`id:picked-box-${c}`)).toBe(true);
    await app.waitFor(`id:toolbar-selected-${id}`, { timeout: 5000 });
    expect(app.shows(`id:toolbar-nearby-${id}`)).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`nearby-added-${colorScheme}`));
  }, 60000);

// a touch screen never hovers: a circle and a press reach 附近 and add from it, the pointer never resting on the toolbar
test('附近 is reached and used with presses alone', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1180,
    height: 820,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': JSON.stringify(saved) },
  });
  await app.waitFor('id:stage-ready', { timeout: 20000 });
  // the teaser, whichever composition the project opens on
  await app.keyboard.press('mod+k');
  await app.waitFor('id:palette', { timeout: 3000 });
  await app.type('id:palette-input', 'teaser');
  await app.waitFor('id:palette-row-composition:teaser', { timeout: 5000 });
  await app.press('id:palette-row-composition:teaser');
  await app.waitFor('id:element-row-intro', { timeout: 20000 });
  await app.wait(1000);
  await app.clear('id:clock');
  await app.type('id:clock', '1.2');
  await app.submit('id:clock');
  await app.wait(400);
  await app.drag('id:inspector', { x: 60, y: 40 });
  await app.waitFor('id:toolbar-cards', { timeout: 5000 });
  // the path is there too
  expect(app.shows('id:toolbar-picked')).toBe(true);
  const id = INTRO.find((c) => app.shows(`id:toolbar-nearby-${c}`));
  expect(id).toBeTruthy();
  await app.press(`id:toolbar-nearby-${id}`);
  await app.waitFor(`id:picked-box-${id}`, { timeout: 5000 });
  await app.waitFor(`id:toolbar-selected-${id}`, { timeout: 5000 });
}, 60000);

// what is near a note is about the note's own time, not the playhead's: moved on to another scene, the cards stay the
// ones its start offered (docs/decisions/studio.md#selection-model)
for (const colorScheme of ['light', 'dark'] as const)
  test(`the cards stay on the note's start as the playhead moves away (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': JSON.stringify(saved) },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.waitUntil(() => !app.shows('id:notice-text'), { timeout: 10000 });
    await app.keyboard.press('mod+k');
    await app.waitFor('id:palette', { timeout: 3000 });
    await app.type('id:palette-input', 'teaser');
    await app.waitFor('id:palette-row-composition:teaser', { timeout: 5000 });
    await app.press('id:palette-row-composition:teaser');
    await app.waitFor('id:element-row-intro', { timeout: 20000 });
    await app.wait(1000);
    await app.clear('id:clock');
    await app.type('id:clock', '1.2');
    await app.submit('id:clock');
    await app.wait(400);
    await app.drag('id:inspector', { x: 60, y: 40 });
    await app.waitFor('id:toolbar-cards', { timeout: 5000 });
    await app.waitUntil(() => INTRO.some((c) => app.shows(`id:toolbar-nearby-${c}`)), { timeout: 5000 });
    await app.waitUntil(() => INTRO.some((c) => app.shows(`id:toolbar-card-picture-${c}`)), { timeout: 10000 });
    await app.wait(800);
    const offered = INTRO.filter((c) => app.shows(`id:toolbar-nearby-${c}`));
    const pictured = offered.filter((c) => app.shows(`id:toolbar-card-picture-${c}`));
    expect(pictured.length).toBeGreaterThan(0);
    await app.screenshot(out(`nearby-start-${colorScheme}`));
    // the playhead goes on to the team's scene, where none of the intro is drawn
    await app.clear('id:clock');
    await app.type('id:clock', '4');
    await app.submit('id:clock');
    await app.wait(1500);
    await app.screenshot(out(`nearby-moved-${colorScheme}`));
    expect(INTRO.filter((c) => app.shows(`id:toolbar-nearby-${c}`))).toEqual(offered);
    for (const c of pictured) expect(app.shows(`id:toolbar-card-picture-${c}`)).toBe(true);
    for (const c of ['card1', 'label1', 'team-footage']) expect(app.shows(`id:toolbar-nearby-${c}`)).toBe(false);
    // with an end, the stretch from start to end is what counts: still the intro's, wherever the playhead is
    await app.press('id:toolbar-range-add-end');
    await app.waitFor('id:toolbar-range-to', { timeout: 3000 });
    await app.clear('id:clock');
    await app.type('id:clock', '4');
    await app.submit('id:clock');
    await app.wait(1500);
    await app.screenshot(out(`nearby-stretch-moved-${colorScheme}`));
    for (const c of offered) expect(app.shows(`id:toolbar-nearby-${c}`)).toBe(true);
    for (const c of ['card1', 'label1', 'team-footage']) expect(app.shows(`id:toolbar-nearby-${c}`)).toBe(false);
  }, 60000);
