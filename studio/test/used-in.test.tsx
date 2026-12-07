// Up a level from a nested composition: the preview header's chip names the compositions that use the one shown (used_in).
// Nothing uses it: no chip. One element uses it: the chip is that composition, and a press opens it in a preview tab
// with nothing picked (no feedback toolbar, even when something was picked below) and the playhead where the shown time
// plays there; an element's own tab goes up to the composition holding it. Several: 用在 N 个合成里, a list with a
// row per use. Against a running `moga serve` (port 8790) on the demo project with its nested compositions
// (node scripts/studio-seed.ts --nested). Pictures in out/studio-nsh/used-in-*.png.
// nsh test --target web test/used-in.test.tsx
import { expect, open, test, type App } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
/** Opens a composition by the palette, as a person would. */
async function openComposition(app: App, name: string) {
  await app.keyboard.press('mod+k');
  await app.waitFor('id:palette', { timeout: 3000 });
  await app.type('id:palette-input', name);
  await app.waitFor(`id:palette-row-composition:${name}`, { timeout: 5000 });
  await app.press(`id:palette-row-composition:${name}`);
  await app.waitFor(`id:tab-composition-${name}`, { timeout: 5000 });
  await app.waitFor('id:stage-ready', { timeout: 20000 });
}
async function goTo(app: App, t: string) {
  await app.clear('id:clock');
  await app.type('id:clock', t);
  await app.submit('id:clock');
  await app.wait(300);
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`the preview header goes up to the compositions that use the one shown (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });

    // nothing uses the teaser: no chip
    await openComposition(app, 'teaser');
    await app.wait(800);
    expect(app.shows('id:used-in')).toBe(false);

    // badge is used once: the chip is 片头; pressed, 片头 opens with nothing picked and the
    // playhead at 1 s (its start) + 0.5 s
    await openComposition(app, 'badge');
    await app.waitFor('id:used-in', { timeout: 5000 });
    // in the preview's header, after its title, level with it
    const header = app.layout('id:header-preview')!;
    const chip = app.layout('id:used-in')!;
    expect(Math.abs(chip.y + chip.height / 2 - (header.y + header.height / 2))).toBeLessThan(2);
    expect(app.shows('id:used-in >> text:片头')).toBe(true);
    await goTo(app, '0.5');
    await app.screenshot(out(`used-in-one-${colorScheme}`));
    // a pick in badge first (C comments on the frame): going up leaves no pick behind
    await app.keyboard.press('c');
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await app.press('id:used-in');
    await app.waitFor('id:tab-composition-intro', { timeout: 5000 });
    await app.waitUntil(() => app.value('id:clock') === '0:01.50', { timeout: 8000 });
    await app.wait(600);
    expect(app.shows('id:selection-toolbar')).toBe(false);
    await app.screenshot(out(`used-in-jumped-${colorScheme}`));
    // 片头 is used nowhere
    expect(app.shows('id:used-in')).toBe(false);

    // stamp is used three times in two compositions: a list with a row per use; 片尾's second use, at 4 s
    await openComposition(app, 'stamp');
    await app.waitFor('id:used-in >> text:用在 2 个合成里', { timeout: 5000 });
    await goTo(app, '1');
    await app.press('id:used-in');
    await app.waitFor('id:used-in-list', { timeout: 3000 });
    for (const row of ['intro-stamp-a', 'outro-stamp-b', 'outro-stamp-c']) expect(app.shows(`id:used-in-${row}`)).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`used-in-many-${colorScheme}`));
    await app.press('id:used-in-outro-stamp-c');
    await app.waitFor('id:tab-composition-outro', { timeout: 5000 });
    await app.waitUntil(() => app.value('id:clock') === '0:05.00', { timeout: 8000 });
    await app.wait(600);
    expect(app.shows('id:selection-toolbar')).toBe(false);

    // the shortcut goes up from badge at once
    await openComposition(app, 'badge');
    await app.waitFor('id:used-in', { timeout: 5000 });
    await app.keyboard.press('mod+up');
    await app.waitFor('id:tab-composition-intro', { timeout: 5000 });
    await app.waitUntil(() => app.value('id:clock') === '0:01.50', { timeout: 8000 });
    await app.wait(600);
    expect(app.shows('id:selection-toolbar')).toBe(false);

    // an element played alone in its own tab (a code layer, a nested composition) goes up to the composition holding
    // it, at the same time, nothing picked
    await openComposition(app, 'teaser');
    await app.press('id:element-open-intro');
    await app.waitFor('id:tab-doc-layer:teaser##intro', { timeout: 5000 });
    await app.waitFor('id:used-in', { timeout: 5000 });
    // the chip is in the preview's header, above the frame
    const up = app.layout('id:used-in')!;
    expect(up.y + up.height <= app.layout('id:stage')!.y).toBe(true);
    await goTo(app, '1');
    await app.screenshot(out(`used-in-layer-${colorScheme}`));
    await app.press('id:used-in');
    // on the teaser's own tab (nothing uses the teaser: no chip), at the same time
    await app.waitUntil(() => !app.shows('id:used-in'), { timeout: 8000 });
    await app.waitUntil(() => app.value('id:clock') === '0:01.00', { timeout: 8000 });
    await app.wait(600);
    expect(app.shows('id:selection-toolbar')).toBe(false);
    await app.screenshot(out(`used-in-layer-up-${colorScheme}`));
  }, 120000);
