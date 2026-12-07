// What is hidden (H) or shown alone (F) on the preview is said on a chip over the play bar's right end, and one press
// shows everything again: hidden, alone, both; only in the tab it was pressed in; undo puts it back; the play row's
// controls never move. At a desktop's and an iPad's size, light and dark. nsh test --target web
// test/visibility.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { pickOnFrame, quiet, SEEDED } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
// the conversation and the preview
const SIMPLE = JSON.stringify({
  layout: {
    t: 'split',
    id: 'root',
    axis: 'row',
    kids: [
      { t: 'stack', id: 'a', tabs: ['chat'] },
      { t: 'stack', id: 'b', tabs: ['preview'] },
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
/** The controls on one line at a desktop's size; beside the conversation on an iPad (with bake, then play beside play)
 * the right group wraps under play, and stays there. */
const oneLine = (app: App, size: string) => {
  const mid = (id: string) => app.layout(`id:${id}`)!.y + app.layout(`id:${id}`)!.height / 2;
  return Math.abs(mid('loop') - mid('play')) < 2 === (size === 'desktop');
};
/** The chip always floats over the play bar's right end: the play row has no room set aside for it. */
const where = (app: App) => (app.shows('id:visibility-badge') ? 'badge' : 'row');
/** Picks what is drawn mid-frame at `t` and presses a key on it (h hides, f shows it alone), then lets the pick go. */
async function onPicked(app: App, t: number, key: 'h' | 'f') {
  await pickOnFrame(app, t);
  await app.waitFor('id:selection-toolbar', { timeout: 5000 });
  await app.keyboard.press(key);
  await app.press('id:toolbar-close');
  await app.wait(300);
}
async function showAll(app: App) {
  await app.press('id:visibility');
  await app.waitUntil(() => !chip(app), { timeout: 3000 });
}
async function openTab(app: App, name: string) {
  if (!app.shows(`id:tab-composition-${name}`)) {
    await app.keyboard.press('mod+k');
    await app.waitFor('id:palette', { timeout: 3000 });
    await app.type('id:palette-input', name);
    await app.waitFor(`id:palette-row-composition:${name}`, { timeout: 5000 });
    await app.press(`id:palette-row-composition:${name}`);
  } else await app.press(`id:tab-handle-composition-${name}`);
  await app.waitFor(`id:tab-composition-${name}`, { timeout: 5000 });
  await app.waitFor('id:stage-ready', { timeout: 20000 });
  await app.wait(300);
}

for (const [size, box] of Object.entries(SIZES))
  for (const colorScheme of ['light', 'dark'] as const)
    test(`hidden and alone are said and shown again (${size}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        ...box,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': SIMPLE },
      });
      await app.waitFor('id:stage-ready', { timeout: 20000 });
      await quiet(app);
      expect(chip(app)).toBe(false);
      expect(oneLine(app, size)).toBe(true);
      const before = row(app);
      await app.screenshot(out(`visibility-none-${size}-${colorScheme}`));

      // hidden: said in the tool row, the other controls where they were; pressed, it shows again
      await onPicked(app, SEEDED.headline, 'h');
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
      await onPicked(app, SEEDED.headline, 'f');
      await app.waitFor('id:visibility', { timeout: 3000 });
      expect(said(app)).toContain('只看：');
      expect(said(app)).not.toContain('隐藏了：');
      await showAll(app);

      // both at once: one hidden, one alone, both said; one press clears both
      await onPicked(app, SEEDED.headline, 'h');
      await onPicked(app, SEEDED.cta, 'f');
      await app.waitFor('id:visibility', { timeout: 3000 });
      expect(said(app)).toContain('隐藏了：');
      expect(said(app)).toContain('只看：');
      expect(row(app)).toEqual(before);
      expect(oneLine(app, size)).toBe(true);
      await quiet(app);
      await app.screenshot(out(`visibility-both-${size}-${colorScheme}`));

      // another tab looks at its own: nothing hidden there; hiding in it, then showing all back in the teaser, leaves it
      await openTab(app, 'teaser-slash');
      expect(chip(app)).toBe(false);
      await onPicked(app, 1, 'h');
      await app.waitFor('id:visibility', { timeout: 3000 });
      await openTab(app, 'teaser');
      expect(said(app)).toContain('只看：');
      await showAll(app);
      await openTab(app, 'teaser-slash');
      expect(chip(app)).toBe(true);
      await showAll(app);
      await openTab(app, 'teaser');
      expect(chip(app)).toBe(false);
    }, 120000);
