// Every panel's own guide: right-clicking the panel's tab offers it in a menu, and choosing it plays the guide on the
// real panel; a panel too short for what is pointed at scrolls it into view, and the lit place stays inside the panel. The library's demo rows show only while the guide plays and are never saved.
// Against `moga serve` on its default port with the demo project (scripts/studio-seed.ts).
// nsh test --target web test/panel-guides.test.tsx
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/panel-guides/${name}.png`;
const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const)
  test(`panel guides (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
      },
    });
    await app.waitFor('id:rail-library', { timeout: 20000 });
    const shot = (name: string) => app.screenshot(out(`${name}-${colorScheme}`));
    // a wheel beat: its label names the wheel (滚轮)
    const wheel = () => app.texts().some((t) => t.includes('滚轮'));

    // the library: no ⓘ beside its tab, even with the pointer over it; the guide is in its right-click menu
    await app.press('id:rail-library');
    await app.waitFor('id:library-drop', { timeout: 10000 });
    await app.hover('id:handle-library');
    await app.wait(400);
    expect(app.count('id:panel-guide-library')).toBe(0);
    await app.rightClick('id:handle-library');
    await app.waitFor('id:panel-guide-library', { timeout: 3000 });
    await app.wait(400);
    await shot('1-menu');

    await app.press('id:panel-guide-library');
    // the demo rows come in and the search is typed
    await app.waitFor('id:card-composition-guide-demo-teaser', { timeout: 10000 });
    await app.waitUntil(() => (app.value('id:browse-search') ?? '').length >= 2, { timeout: 15000 });
    await app.wait(600);
    await shot('2-library-find');
    // Shift-click picks a second row: the bar for several shows
    await app.waitFor('id:picked-bar', { timeout: 40000 });
    await app.wait(300);
    await shot('3-library-pick');
    await app.waitFor('id:guide-finish', { timeout: 40000 });
    await shot('4-library-done');
    await app.press('id:guide-finish');
    // the demo rows are gone, and the view and search are as they were
    await app.wait(300);
    expect(app.count('id:card-composition-guide-demo-teaser')).toBe(0);
    expect(app.count('id:item-composition-guide-demo-teaser')).toBe(0);
    expect(app.value('id:browse-search') ?? '').toBe('');

    // the timeline: a pinch, drawn as two fingertips, zooms the lanes
    await play(app, 'timeline');
    await app.waitFor('id:guide-fingers', { timeout: 30000 });
    await app.wait(900);
    await shot('5-timeline-pinch');
    // then the mouse way: a mouse beside the pointer, its wheel rolling up over the ruler
    await app.waitUntil(wheel, { timeout: 20000 });
    await app.wait(1300);
    await shot('5b-timeline-wheel');
    await app.waitFor('id:guide-finish', { timeout: 60000 });
    await app.press('id:guide-finish');

    // the preview: two fingers sideways run through the film
    await play(app, 'preview');
    await app.waitFor('id:guide-fingers', { timeout: 20000 });
    await app.wait(900);
    await shot('6-preview-swipe');
    await app.waitUntil(wheel, { timeout: 20000 });
    await app.wait(1300);
    await shot('6b-preview-wheel');
    await app.waitFor('id:guide-finish', { timeout: 60000 });
    await shot('7-preview-done');
    await app.press('id:guide-finish');
  }, 240000);

/** Opens a panel from the rail (unless it shows), right-clicks its tab and plays its guide from the menu. */
async function play(app: Awaited<ReturnType<typeof open>>, id: string) {
  if (!app.count(`id:handle-${id}`)) await app.press(`id:rail-${id}`);
  await app.rightClick(`id:handle-${id}`);
  await app.waitFor(`id:panel-guide-${id}`, { timeout: 3000 });
  await app.press(`id:panel-guide-${id}`);
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`the other panels' guides (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:rail-library', { timeout: 20000 });
    await app.wait(1000);
    const shot = (name: string) => app.screenshot(out(`${name}-${colorScheme}`));
    const finish = async () => {
      await app.waitFor('id:guide-finish', { timeout: 90000 });
      await app.press('id:guide-finish');
      await app.wait(300);
    };

    // the chat: a message typed but never sent, @ opening its list, the list of conversations
    await play(app, 'chat');
    await app.waitUntil(() => (app.value('id:composer') ?? '').length > 3, { timeout: 15000 });
    await app.wait(1200);
    await shot('8-chat-write');
    await app.waitFor('id:suggestions', { timeout: 20000 });
    await app.wait(500);
    await shot('9-chat-mention');
    await finish();
    expect((app.value('id:composer') ?? '').trim()).toBe('');

    // feedback: the kind chips narrow the list
    await play(app, 'comments');
    await app.wait(2500);
    await shot('10-comments');
    await finish();

    // history: a version name typed, never saved
    await play(app, 'history');
    await app.waitUntil(() => (app.value('id:snapshot-name') ?? '').length > 2, { timeout: 30000 });
    await app.wait(800);
    await shot('11-history-snapshot');
    await finish();
    expect(app.count('id:snapshot-name')).toBe(0);

    // exports: the dialog, then two sample rows that are never rendered
    await play(app, 'exports');
    await app.waitFor('id:export-dialog', { timeout: 15000 });
    await app.wait(1500);
    await shot('12-exports-dialog');
    await app.waitUntil(() => !app.count('id:export-dialog'), { timeout: 30000 });
    await app.wait(2500);
    await shot('13-exports-queue');
    await finish();
    expect(app.count('id:export-row--1')).toBe(0);
  }, 300000);

// A short panel: the library dragged above the chat, half a short window high, too short for its rows. Each row the
// guide points at is scrolled into view, and the lit place and the pointer stay inside the library, never over the
// chat below it.
for (const colorScheme of ['light', 'dark'] as const)
  test(`a short panel's guide stays inside it (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1280,
      height: 520,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:rail-library', { timeout: 20000 });
    await app.wait(1000);
    const shot = (name: string) => app.screenshot(out(`${name}-${colorScheme}`));
    if (!app.count('id:handle-library')) await app.press('id:rail-library');
    // its tab dragged to the top of its own place: the library above, the chat below it
    const h = app.layout('id:handle-library');
    await app.drag('id:handle-library', { x: 0, y: 100 - (h.y + h.height / 2) });
    await app.wait(800);
    const lib = app.layout('id:panel-library');
    expect(lib.height < 260).toBe(true);
    await play(app, 'library');
    // the lit place, each time it shows, is inside the library (its ring reaches PAD past the place)
    const PAD = 6;
    let checked = 0;
    let shotTaken = false;
    while (!app.count('id:guide-finish')) {
      // a step's lit place may come and go between two looks: only a pair seen together counts
      const s = app.count('id:guide-spot') ? app.layout('id:guide-spot') : null;
      const p = app.count('id:panel-library') ? app.layout('id:panel-library') : null;
      if (s && p) {
        expect(s.y >= p.y - PAD && s.y + s.height <= p.y + p.height + PAD).toBe(true);
        expect(s.x >= p.x - PAD && s.x + s.width <= p.x + p.width + PAD).toBe(true);
        checked++;
        // Shift-click on the second row, which lay past the library's end
        if (!shotTaken && app.texts().includes('Shift + 点击')) {
          await app.wait(300);
          await shot('15-short-library-pick');
          shotTaken = true;
        }
      }
      await app.wait(150);
    }
    expect(checked > 10).toBe(true);
    await app.press('id:guide-finish');
  }, 240000);
