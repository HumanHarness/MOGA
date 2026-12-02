// Projects: the start screen (全部工程) lists the projects, and a new one made there starts empty in a window of its own (every project is a
// window, test/windows.test.tsx), with its own tabs, library and conversation.
import { expect, open, test } from 'nsh/test';
import { pickFilter } from './place';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`projects ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      platform: 'macos',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-home');
    await app.waitFor('id:launch-recent');
    expect(app.texts()).toContain('Tobs');
    await app.screenshot(out(`projects-${colorScheme}`));

    // a new project: a window of its own; at the next launch the first window opens on it, with nothing open and
    // nothing in its library
    const name = `试试 ${colorScheme} ${Date.now() % 100000}`;
    await app.press('id:launch-new');
    await app.type('id:launch-field', name);
    await app.press('id:launch-go');
    await app.waitUntil(() => app.windowIds().some((x) => x.startsWith('project-')), { timeout: 10000 });
    const id = app
      .windowIds()
      .find((x) => x.startsWith('project-'))!
      .slice('project-'.length);
    const fresh = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      platform: 'macos',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list', 'moga.project': id },
    });
    await fresh.waitFor('id:stage', { timeout: 20000 });
    expect(fresh.storage()['moga.project']).toBe(id);
    expect(fresh.shows('text:Tobs teaser')).toBe(false);
    await fresh.press('id:rail-library');
    await fresh.wait(800);
    expect(fresh.shows('text:Tobs teaser')).toBe(false);
    await fresh.screenshot(out(`projects-new-${colorScheme}`));

    // the library over every project: the first project's film, imported, opens here as this project's own copy
    await pickFilter(fresh, 'scope-all');
    await fresh.waitFor('label:把 Tobs 的合成 Tobs teaser 复制到这个工程', { timeout: 10000 });
    await fresh.screenshot(out(`library-all-${colorScheme}`));
    await fresh.press('label:把 Tobs 的合成 Tobs teaser 复制到这个工程');
    await fresh.waitFor('id:stage-ready', { timeout: 20000 });
    await pickFilter(fresh, 'scope-here');
    await fresh.waitFor('id:item-composition-teaser');
    expect(fresh.texts()).toContain('来自 Tobs');
    await fresh.screenshot(out(`library-imported-${colorScheme}`));
    // the preview says it is a copy; changing the original too takes one confirmation
    await fresh.waitFor('id:copy-note');
    await fresh.press('id:update-original');
    await fresh.waitFor('id:update-original-confirm');
    await fresh.screenshot(out(`copy-confirm-${colorScheme}`));
    await fresh.press('id:update-original-confirm');
    await fresh.waitUntil(() => fresh.texts().some((t) => t.startsWith('已经写回 Tobs')), { timeout: 10000 });

    // and back in the first project's window: its library says another project uses its film
    await app.press('id:rail-library');
    await pickFilter(app, 'scope-shared');
    await app.waitFor('id:used-composition-teaser', { timeout: 10000 });
    await app.screenshot(out(`library-shared-${colorScheme}`));
    await pickFilter(app, 'scope-here');
  }, 120000);
