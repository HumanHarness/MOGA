// Projects: the 工程 panel lists the projects, a new one starts empty, and the window moves between them with its tabs,
// library and conversation following.
import { expect, open, test } from 'nsh/test';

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
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-projects');
    await app.waitFor('id:projects');
    expect(app.texts()).toContain('Tobs');
    await app.screenshot(out(`projects-${colorScheme}`));

    // a new project: the window moves to it, with nothing open and nothing in its library
    const name = `试试 ${colorScheme}`;
    await app.press('id:project-new');
    await app.type('id:project-name', name);
    await app.press('id:project-create');
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('这个窗口正在用')) && app.texts().includes(name), { timeout: 10000 });
    expect(app.shows('text:Tobs teaser')).toBe(false);
    await app.press('id:rail-library');
    await app.wait(800);
    expect(app.shows('text:Tobs teaser')).toBe(false);
    await app.screenshot(out(`projects-new-${colorScheme}`));

    // the library over every project: the first project's film, imported, opens here as this project's own copy
    await app.press('id:scope-all');
    await app.waitFor('label:把 Tobs 的合成 Tobs teaser 复制到这个工程', { timeout: 10000 });
    await app.screenshot(out(`library-all-${colorScheme}`));
    await app.press('label:把 Tobs 的合成 Tobs teaser 复制到这个工程');
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.press('id:scope-here');
    await app.waitFor('id:item-composition-teaser');
    expect(app.texts()).toContain('来自 Tobs');
    await app.screenshot(out(`library-imported-${colorScheme}`));
    // the preview says it is a copy; changing the original too takes one confirmation
    await app.waitFor('id:copy-note');
    await app.press('id:update-original');
    await app.waitFor('id:update-original-confirm');
    await app.screenshot(out(`copy-confirm-${colorScheme}`));
    await app.press('id:update-original-confirm');
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('已经写回 Tobs')), { timeout: 10000 });

    // and back: the first project opens its film again
    await app.press('id:rail-projects');
    await app.press('label:打开工程 Tobs');
    await app.waitFor('text:Tobs teaser', { timeout: 10000 });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // and the first project's library says another project uses its film
    await app.press('id:rail-library');
    await app.press('id:scope-shared');
    await app.waitFor('id:used-composition-teaser', { timeout: 10000 });
    await app.screenshot(out(`library-shared-${colorScheme}`));
    await app.press('id:scope-here');
  }, 120000);
