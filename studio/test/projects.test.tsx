// Projects: the 工程 panel lists the projects, a new one starts empty, and the window moves between them with its tabs,
// library and conversation following.
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`projects ${colorScheme}`, async () => {
    const app = await open('../App.tsx', { width: 1440, height: 900, colorScheme, network: 'live' });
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

    // and back: the first project opens its film again
    await app.press('id:rail-projects');
    await app.press('label:打开工程 Tobs');
    await app.waitFor('text:Tobs teaser', { timeout: 10000 });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
  }, 120000);
