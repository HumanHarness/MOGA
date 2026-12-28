// What is hidden (H) or shown alone (F) on the preview is said on a chip over the play bar's right end, and one press
// shows everything again: hidden, alone, both; only in the tab it was pressed in; undo takes back each of these before it takes back a change to the project; the play row's
// controls never move. At a desktop's and an iPad's size, light and dark. The elements are picked on the timeline, which
// a run with no window draws too: node scripts/studio-ui.ts studio/test/visibility.test.tsx
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';
import { quiet } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
// the conversation, and the preview over the timeline
const SIMPLE = JSON.stringify({
  layout: {
    t: 'split',
    id: 'root',
    axis: 'row',
    kids: [
      { t: 'stack', id: 'a', tabs: ['chat'] },
      {
        t: 'split',
        id: 'c',
        axis: 'col',
        kids: [
          { t: 'stack', id: 'b', tabs: ['preview'] },
          { t: 'stack', id: 'd', tabs: ['timeline'] },
        ],
      },
    ],
  },
});
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const SIZES = { desktop: { width: 1440, height: 900 }, ipad: { width: 1180, height: 820 } };

type App = Awaited<ReturnType<typeof open>>;
const chip = (app: App) => app.shows('id:visibility');
/** What the chip names on a pause: 隐藏了：… for what is hidden, 只看：… for what is shown alone. */
const said = (app: App) => app.accessibility('id:visibility')?.label ?? '';
/** Where the row's other controls are, and how tall the tool row and the play bar are: nothing moves or wraps when the
 * indicator comes or goes. */
const row = (app: App) => [
  ...['play', 'clock-chip', 'comment-frame', 'volume', 'loop', 'playbar'].map((id) => app.layout(`id:${id}`)!).map((r) => `${r.x},${r.y},${r.width}`),
  `tool-row ${app.layout('id:tool-row')!.height}`,
];
/** The controls under the play bar on one line: the loop button level with play. */
/** The controls on one line at a desktop's size; beside the conversation on an iPad the right group wraps under play,
 * and stays there. */
const oneLine = (app: App, size: string) => {
  const mid = (id: string) => app.layout(`id:${id}`)!.y + app.layout(`id:${id}`)!.height / 2;
  return Math.abs(mid('loop') - mid('play')) < 2 === (size === 'desktop');
};
/** The chip always floats over the play bar's right end: the play row has no room set aside for it. */
const where = (app: App) => (app.shows('id:visibility-badge') ? 'badge' : 'row');
/** Picks a clip on the timeline and presses a key on it (h hides, f shows it alone), then lets the pick go. */
async function onPicked(app: App, clip: string, key: 'h' | 'f') {
  await app.waitFor(`id:timeline-clip-${clip}`, { timeout: 10000 });
  await app.drag(`id:timeline-clip-${clip}`, { x: 0, y: 0 });
  await app.waitFor('id:pick-toolbar', { timeout: 5000 });
  await app.keyboard.press(key);
  await app.press('id:pick-close');
  await app.wait(300);
}
async function showAll(app: App) {
  await app.press('id:visibility');
  await app.waitUntil(() => !chip(app), { timeout: 3000 });
}
async function openTab(app: App, name: string) {
  if (!app.shows(`id:tab-tsx-compositions/${name}.tsx`)) {
    await app.film(name);
  } else await app.press(`id:tab-handle-tsx-compositions/${name}.tsx`);
  await app.waitFor(`id:tab-tsx-compositions/${name}.tsx`, { timeout: 5000 });
  await app.staged({ timeout: 20000 });
  await app.wait(300);
}

for (const [size, box] of Object.entries(SIZES))
  for (const colorScheme of THEMES)
    test(`hidden and alone are said and shown again (${size}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        ...box,
        colorScheme,
        storage: { 'moga.settings': ZH, 'moga.layout.v2': SIMPLE },
      });
      await app.staged({ timeout: 20000 });
      await quiet(app);
      expect(chip(app)).toBe(false);
      expect(oneLine(app, size)).toBe(true);
      const before = row(app);
      await app.screenshot(out(`visibility-none-${size}-${colorScheme}`));

      // hidden: said in the tool row, the other controls where they were; pressed, it shows again
      await onPicked(app, 'v2/title', 'h');
      await app.waitFor('id:visibility', { timeout: 3000 });
      expect(said(app)).toContain('隐藏了：');
      expect(said(app)).not.toContain('只看：');
      expect(row(app)).toEqual(before);
      expect(oneLine(app, size)).toBe(true);
      expect(where(app)).toBe('badge');
      await app.screenshot(out(`visibility-hidden-${size}-${colorScheme}`));
      await showAll(app);
      expect(row(app)).toEqual(before);

      // undo puts it back, and it clears again
      await quiet(app);
      await app.keyboard.press('mod+z');
      await app.waitFor('id:visibility', { timeout: 3000 });
      expect(said(app)).toContain('隐藏了：');
      await showAll(app);

      // alone: the same
      await onPicked(app, 'v2/title', 'f');
      await app.waitFor('id:visibility', { timeout: 3000 });
      expect(said(app)).toContain('只看：');
      expect(said(app)).not.toContain('隐藏了：');
      await showAll(app);

      // both at once: one hidden, one alone, both said; one press clears both
      await onPicked(app, 'v2/title', 'h');
      await onPicked(app, 'v1/shot-a', 'f');
      await app.waitFor('id:visibility', { timeout: 3000 });
      expect(said(app)).toContain('隐藏了：');
      expect(said(app)).toContain('只看：');
      expect(row(app)).toEqual(before);
      expect(oneLine(app, size)).toBe(true);
      await quiet(app);
      await app.screenshot(out(`visibility-both-${size}-${colorScheme}`));

      // another tab looks at its own: nothing hidden there; hiding in it, then showing all back in the first, leaves it
      await openTab(app, 'teaser-slash');
      expect(chip(app)).toBe(false);
      await onPicked(app, 'chip', 'h');
      await app.waitFor('id:visibility', { timeout: 3000 });
      await openTab(app, 'cut');
      expect(said(app)).toContain('只看：');
      await showAll(app);
      await openTab(app, 'teaser-slash');
      expect(chip(app)).toBe(true);
      await showAll(app);
      await openTab(app, 'cut');
      expect(chip(app)).toBe(false);
    }, 120000);

const start = async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    ...SIZES.desktop,
    colorScheme: 'light',
    storage: { 'moga.settings': ZH, 'moga.layout.v2': SIMPLE },
  });
  await app.staged({ timeout: 20000 });
  await quiet(app);
  return app;
};
const undo = (app: App) => app.keyboard.press('mod+z');

test('undo takes back what was hidden or shown alone, then the project (#3109)', async () => {
  const app = await start();
  const shot = 'id:timeline-clip-v1/shot-b';
  const deleted = async () => {
    await app.drag(shot, { x: 0, y: 0 });
    await app.waitFor('id:pick-toolbar', { timeout: 5000 });
    await app.keyboard.press('Delete');
    await app.waitUntil(() => !app.shows(shot), { timeout: 5000 });
    await quiet(app);
  };
  await deleted();
  await onPicked(app, 'v2/title', 'h');
  const hidden = said(app);
  await onPicked(app, 'v1/shot-a', 'f');
  expect(said(app)).toContain('只看：');
  await undo(app);
  await app.waitUntil(() => said(app) === hidden, { timeout: 3000 });
  await undo(app);
  await app.waitUntil(() => !chip(app), { timeout: 3000 });
  await app.wait(500);
  expect(app.shows(shot)).toBe(false);
  await undo(app);
  await app.waitFor(shot, { timeout: 5000 });

  // the project changed since: its change goes first, and what is hidden stays
  await quiet(app);
  await onPicked(app, 'v2/title', 'h');
  await deleted();
  await undo(app);
  await app.waitFor(shot, { timeout: 5000 });
  expect(said(app)).toBe(hidden);
  await showAll(app);
}, 120000);

test('hidden, alone, shown and undone in any order in two tabs, monkey', async () => {
  const app = await start();
  let random = Number(process.env.SEED ?? 1) | 1;
  const roll = (n: number) => {
    random ^= random << 13;
    random ^= random >>> 17;
    random ^= random << 5;
    return (random >>> 0) % n;
  };
  const tabs = [
    { name: 'cut', clips: ['v2/title', 'v1/shot-a'], now: '', before: [] as string[] },
    { name: 'teaser-slash', clips: ['chip'], now: '', before: [] as string[] },
  ];
  let tab = tabs[0]!;
  const did: string[] = [];
  for (let i = 0; i < 40; i++) {
    const what = roll(8);
    if (what === 0) {
      tab = tabs[1 - tabs.indexOf(tab)]!;
      await openTab(app, tab.name);
      did.push(tab.name);
    } else if (what < 4) {
      // with nothing of its own to take back, undo is the project's
      if (!tab.before.length) continue;
      await undo(app);
      tab.now = tab.before.pop()!;
      did.push('undo');
    } else if (what === 4) {
      if (!tab.now) continue;
      await app.press('id:visibility');
      tab.before.push(tab.now);
      tab.now = '';
      did.push('show all');
    } else {
      const [clip, key] = [tab.clips[roll(tab.clips.length)]!, roll(2) ? 'h' : 'f'] as const;
      await onPicked(app, clip, key);
      tab.before.push(tab.now);
      tab.now = said(app);
      did.push(`${key} ${clip}`);
      continue;
    }
    await app.wait(300);
    if (said(app) !== tab.now) throw new Error(`after ${did.join(', ')}: "${said(app)}", not "${tab.now}"`);
  }
}, 240000);
