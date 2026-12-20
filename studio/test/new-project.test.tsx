// A new project from the start screen opens on its main composition (主合成): the preview shows it in a tab, empty and
// ready to build in, so nothing has to be made before the first edit. The setup asks which editor the person comes from
// (剪映 here) for their keys. Light and dark pictures of the Studio as it
// opens land in out/studio-nsh/.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const SEEN = { 'moga.seen-version': '9.9.9' };
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a new project opens on its main composition (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1', ...SEEN },
    });
    await app.waitFor('id:launch-new', { timeout: 20000 });
    await app.press('id:launch-new');
    await app.waitFor('id:launch-field');
    // a name of its own on every run: a project folder keeps its name
    await app.type('id:launch-field', `主合成 ${colorScheme} ${Date.now() % 100000}`);
    await app.press('id:launch-go');
    await app.waitUntil(() => !app.shows('id:launcher'), { timeout: 10000 });
    // the first project opened asks how the window looks, then the layout: the one with the preview and the timeline
    await app.waitFor('id:setup-look', { timeout: 10000 });
    await app.press('id:setup-next');
    await app.waitFor('id:preset-simple', { timeout: 3000 });
    await app.press('id:preset-simple');
    // the editor they come from sets their keys: 剪映's, its select tool on A
    await app.press('id:setup-editor-jianying');
    await app.waitUntil(() => app.accessibility('id:setup-editor-jianying')?.selected === true, { timeout: 3000 });
    await app.screenshot(out(`new-project-editor-${colorScheme}`));
    await app.press('id:layout-go');
    await app.waitUntil(() => !app.shows('id:layout-dialog'), { timeout: 3000 });
    const main = 'tsx-compositions/main.tsx';
    await app.waitFor(`id:tab-${main}`, { timeout: 5000 });
    const handle = app.accessibility(`id:tab-handle-${main}`);
    expect(handle?.selected).toBe(true);
    expect(handle?.label).toContain('主合成');
    expect(app.shows('text:主合成')).toBe(true);
    await app.wait(800);
    await app.screenshot(out(`new-project-${colorScheme}`));
  }, 60000);
