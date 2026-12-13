// The palette (Ctrl/⌘+K): it finds what is in the library, grouped by kind with compositions first, the library's kinds
// as chips under the field; empty, it starts with the preview's open tabs and what was opened lately. The arrows move
// the highlight, Enter opens an asset in a preview tab and Shift+Enter puts it into the message: at the composer's caret
// when it had the focus, else at the end. Against a running `moga serve` on the demo project
// (node scripts/studio-seed.ts); pictures in out/studio-nsh/palette-*.png.
import { expect, open, test, type App } from 'nsh/test';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const chips = 'id:composer >> id:draft-chip';
// the composer's words as the tests read them: a chip is one object replacement character
const CHIP = '￼';
const says = (app: App, words: string) => app.waitUntil(() => app.texts().includes(words), { timeout: 5000 });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

/** Opens the palette by its keys, finds the composition teaser and puts it into the message. */
async function cite(app: App) {
  await app.keyboard.press('mod+k');
  await app.waitFor('id:palette', { timeout: 3000 });
  await app.type('id:palette-input', 'teaser');
  await app.waitFor('id:palette-row-composition:teaser', { timeout: 5000 });
  await app.keyboard.press('shift+enter');
  await app.waitUntil(() => !app.shows('id:palette'), { timeout: 3000 });
}

/** Where a row is down the list (its top), to check the order rows come in. */
const top = (app: App, row: string) => app.layout(`id:palette-row-${row}`)?.y ?? -1;
const before = (app: App, ...rows: string[]) => rows.every((r, i) => i === 0 || top(app, rows[i - 1]) < top(app, r));

for (const colorScheme of ['light', 'dark'] as const)
  test(`the palette finds, filters, opens and quotes what is in the library (${colorScheme})`, async () => {
    // the list: the order is checked down it (the grid's own test is palette-grid.test.tsx)
    const storage = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.palette-view': 'list' };
    const options = { locale: 'zh-CN', width: 1440, height: 900, colorScheme, network: 'live' as const };
    // the project's key on this computer, learnt from a first run that opens something; the run after starts with
    // things opened before
    const first = await open('../App.tsx', { ...options, storage });
    await first.waitFor('id:stage-ready', { timeout: 20000 });
    await first.keyboard.press('mod+k');
    await first.type('id:palette-input', 'botCard');
    await first.waitFor('id:palette-row-asset:botCard', { timeout: 5000 });
    await first.keyboard.press('enter');
    await first.waitUntil(() => Object.keys(first.storage()).some((k) => k.startsWith('moga.palette-recent.')), { timeout: 3000 });
    const recent = Object.keys(first.storage()).find((k) => k.startsWith('moga.palette-recent.'))!;
    const app = await open('../App.tsx', { ...options, storage: { ...storage, [recent]: JSON.stringify(['asset:title', 'skill:brief']) } });
    await app.waitFor('id:stage-ready', { timeout: 20000 });

    // empty: what is open in the preview (teaser), then what was opened lately, then the library, compositions first
    await app.keyboard.press('mod+k');
    await app.waitFor('id:palette', { timeout: 3000 });
    await app.waitFor('id:palette-row-composition:teaser-slash', { timeout: 5000 });
    expect(app.shows('id:palette-group-open')).toBe(true);
    expect(app.shows('id:palette-group-recent')).toBe(true);
    expect(before(app, 'composition:teaser', 'asset:title', 'skill:brief', 'composition:teaser-slash', 'asset:botCard')).toBe(true);
    // only the library: no panels, no Settings pages, no projects
    for (const gone of ['panel:chat', 'settings:keys']) expect(app.shows(`id:palette-row-${gone}`)).toBe(false);
    await app.screenshot(out(`palette-empty-${colorScheme}`));

    // typed: as well matched, what was opened lately comes first (title before cardLabel and subtitle, all "text")
    await app.type('id:palette-input', 'text');
    await app.waitFor('id:palette-row-asset:cardLabel', { timeout: 3000 });
    expect(before(app, 'asset:title', 'asset:cardLabel', 'asset:subtitle')).toBe(true);
    expect(app.shows('id:palette-group-recent')).toBe(false);
    // a Chinese title by its pinyin initials (调用: dy)
    await app.clear('id:palette-input');
    await app.type('id:palette-input', 'dy');
    await app.waitFor('id:palette-row-composition:teaser-slash', { timeout: 3000 });
    await app.clear('id:palette-input');
    await app.type('id:palette-input', 'card');
    await app.waitFor('id:palette-row-asset:botCard', { timeout: 5000 });
    await app.screenshot(out(`palette-results-${colorScheme}`));

    // the kinds narrow it, several at once; 素材 brings up its own kinds
    await app.clear('id:palette-input');
    await app.press('id:palette-kind-skill');
    await app.waitUntil(() => !app.shows('id:palette-row-composition:teaser'), { timeout: 3000 });
    expect(app.shows('id:palette-row-skill:brief')).toBe(true);
    expect(app.shows('id:palette-media-image')).toBe(false);
    await app.press('id:palette-kind-asset');
    await app.press('id:palette-media-image');
    await app.waitUntil(() => !app.shows('id:palette-row-asset:botCard'), { timeout: 3000 });
    expect(app.shows('id:palette-row-media:media/aurora.webp')).toBe(true);
    expect(app.shows('id:palette-row-skill:brief')).toBe(true);
    await app.screenshot(out(`palette-filtered-${colorScheme}`));
    // closing lets the kinds go
    await app.keyboard.press('escape');
    await app.keyboard.press('mod+k');
    await app.waitFor('id:palette-row-composition:teaser-slash', { timeout: 5000 });

    // an element, by its words, with the composition it is in; 元素 narrows to elements
    await app.keyboard.press('escape');
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', '消息一起');
    await app.waitFor('id:palette-row-element:teaser-slash#say', { timeout: 5000 });
    await app.press('id:palette-kind-element');
    await app.waitFor('id:palette-group-element', { timeout: 3000 });
    expect(app.shows('id:palette-group-skill')).toBe(false);
    expect(app.texts().some((t) => t.includes('Tobs · / 调用 Skill 里的元素'))).toBe(true);
    await app.screenshot(out(`palette-element-${colorScheme}`));
    // Enter: its composition comes into a tab (it was not one), the playhead goes where it comes in, and it is picked
    expect(app.shows('id:tab-composition-teaser-slash')).toBe(false);
    await app.keyboard.press('enter');
    await app.waitUntil(() => !app.shows('id:palette'), { timeout: 3000 });
    await app.waitFor('id:tab-composition-teaser-slash', { timeout: 5000 });
    await openWords(app, 5000);
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    expect(app.texts().some((t) => t.includes('say'))).toBe(true);
    await app.waitUntil(() => JSON.parse(app.storage()[recent] ?? '{}').keys?.[0] === 'element:teaser-slash#say', { timeout: 3000 });
    await app.screenshot(out(`palette-element-picked-${colorScheme}`));
    // empty, it is among what was opened lately
    await app.keyboard.press('mod+k');
    await app.waitFor('id:palette-row-element:teaser-slash#say', { timeout: 3000 });
    expect(before(app, 'composition:teaser-slash', 'element:teaser-slash#say')).toBe(true);
    // Shift+Enter puts the element into the message being written
    await app.type('id:palette-input', '消息一起');
    await app.waitFor('id:palette-row-element:teaser-slash#say', { timeout: 5000 });
    await app.keyboard.press('shift+enter');
    await app.waitUntil(() => !app.shows('id:palette'), { timeout: 3000 });
    await app.waitFor(`${chips} >> text:say`, { timeout: 5000 });
    await app.keyboard.press('mod+k');
    await app.waitFor('id:palette', { timeout: 3000 });

    // an asset by name: the arrows move, Enter opens it in a preview tab, and it is remembered
    // (素材 on: the elements that use a card stay out of this list)
    await app.press('id:palette-kind-asset');
    await app.type('id:palette-input', 'card');
    await app.waitFor('id:palette-row-asset:botCard', { timeout: 5000 });
    // cardLabel comes first; the arrows take the highlight to botCard (down past it and back up to check both ways)
    const rows = () => app.texts().filter((t) => t === 'cardLabel' || t === 'botCard');
    const down = rows()[0] === 'botCard' ? 0 : 1;
    for (let i = 0; i < down + 1; i++) await app.keyboard.press('down');
    await app.keyboard.press('up');
    await app.keyboard.press('enter');
    await app.waitUntil(() => !app.shows('id:palette'), { timeout: 3000 });
    await app.waitFor('id:tab-asset-botCard', { timeout: 5000 });
    expect(app.shows('id:tab-asset-cardLabel')).toBe(false);
    await app.waitUntil(() => JSON.parse(app.storage()[recent] ?? '{}').keys?.[0] === 'asset:botCard', { timeout: 3000 });
    await app.screenshot(out(`palette-opened-${colorScheme}`));

    // Shift+Enter puts it into the message being written instead
    await cite(app);
    await app.waitFor(chips, { timeout: 5000 });

    // the composer has the focus now, and the shortcut still opens the palette; Escape closes it
    await app.keyboard.press('mod+k');
    await app.waitFor('id:palette', { timeout: 3000 });
    await app.keyboard.press('escape');
    await app.wait(300);
    expect(app.shows('id:palette')).toBe(false);
  }, 120000);

// "hello world" with the caret put after "hello", then a reference cited
for (const colorScheme of ['light', 'dark'] as const)
  for (const at of ['caret', 'end'] as const)
    test(`a reference goes in at the ${at} (${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        width: 1440,
        height: 900,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
      });
      await app.waitFor('id:stage-ready', { timeout: 20000 });
      await app.type('id:composer', 'hello world');
      await says(app, 'hello world');
      for (let i = 0; i < ' world'.length; i++) await app.keyboard.press('left');
      // a click on the preview (it hears the mouse, not presses) takes the focus from the composer
      if (at === 'end') await app.drag('id:inspector', { x: 1 });
      await cite(app);
      await app.waitFor(chips, { timeout: 5000 });
      const cited = (typed: string) => (at === 'caret' ? `hello${CHIP} ${typed} world` : `hello world${CHIP} ${typed}`);
      await says(app, cited(''));
      expect(app.count(chips)).toBe(1);
      // the composer has the focus: the next key goes in right after the chip
      await app.keyboard.press('x');
      await says(app, cited('x'));
      await app.screenshot(out(`palette-cited-${at}-${colorScheme}`));
    }, 60000);
