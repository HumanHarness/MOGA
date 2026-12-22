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
    let app = await open('./tsx-follow-entry.tsx', {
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
    // A seeded shuffle visits both layouts and all six key presets, including a trip back to appearance.
    const seed = colorScheme === 'light' ? 811 : 812;
    let state = seed;
    const actions = [
      'preset-simple',
      'preset-pro',
      'setup-editor-premiere',
      'setup-editor-resolve',
      'setup-editor-finalcut',
      'setup-editor-aftereffects',
      'setup-editor-moga',
      'setup-editor-jianying',
      'setup-back',
    ];
    while (actions.length) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const [action] = actions.splice(state % actions.length, 1);
      await app.press(`id:${action}`);
      if (action === 'setup-back') {
        await app.waitFor('id:setup-look');
        await app.press('id:setup-next');
        await app.waitFor('id:preset-simple');
      } else await app.waitUntil(() => app.accessibility(`id:${action}`)?.selected === true, { timeout: 3000 });
    }
    const layout = colorScheme === 'light' ? 'simple' : 'pro';
    await app.press(`id:preset-${layout}`);
    await app.press('id:setup-editor-jianying');
    await app.waitUntil(() => app.accessibility('id:setup-editor-jianying')?.selected === true, { timeout: 3000 });
    await app.wait(350);
    await app.screenshot(out(`new-project-editor-${colorScheme}`));
    await app.press('id:layout-go');
    await app.waitUntil(() => !app.shows('id:layout-dialog'), { timeout: 3000 });
    const main = 'tsx-compositions/main.tsx';
    await app.waitFor(`id:tab-${main}`, { timeout: 5000 });
    await app.waitFor('id:panel-chat');
    await app.waitFor('id:panel-preview');
    expect(app.shows('id:panel-timeline')).toBe(layout === 'pro');
    expect(app.storage()['moga.preset']).toBe(layout);
    expect(app.storage()['moga.setup']).toBe('done');
    const handle = app.accessibility(`id:tab-handle-${main}`);
    expect(handle?.selected).toBe(true);
    expect(handle?.label).toContain('主合成');
    expect(app.shows('text:主合成')).toBe(true);
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.screenshot(out(`new-project-${colorScheme}`));

    await app.rightClick(`id:tab-handle-${main}`);
    await app.waitFor('id:tab-menu-pin');
    await app.press('id:tab-menu-pin');
    const pin = `id:pin-handle-${main}`;
    await app.waitFor(pin);
    await app.hover('id:rail-chat');
    await app.wait(500);
    await app.screenshot(out(`pin-${colorScheme}`));
    const label = app.layout(`id:pin-name-${main}`)!;
    const grid = app.layout('id:pin-scroll')!;
    expect(label.y + label.height <= grid.y + grid.height + 1).toBe(true);
    const savedPins = () => JSON.parse(Object.entries(app.storage()).find(([k]) => k.startsWith('moga.pins.'))?.[1] ?? '[]');
    const origin = savedPins()[0].origin;
    expect(typeof origin).toBe('string');
    await app.keyboard.press('f6');
    const next = 'id:pin-handle-tsx-compositions/intro.tsx';
    await app.waitFor(next, { timeout: 10000 });
    expect(app.shows(pin)).toBe(false);
    expect(app.accessibility(next)?.label).toBe('主合成');
    expect(app.accessibility(next)?.selected).toBe(true);
    expect(savedPins()).toEqual([{ kind: 'tsx', name: 'compositions/intro.tsx', origin }]);
    await app.keyboard.press('f8');
    await app.waitUntil(() => app.accessibility(next)?.selected === false);
    await app.press(next);
    await app.waitUntil(() => app.accessibility(next)?.selected === true);
    await app.hover('id:rail-chat');
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.wait(500);
    expect(app.shows('id:error-notice')).toBe(false);
    await app.screenshot(out(`rename-${colorScheme}`));
    // Launch a fresh Studio runtime on the same project. The pin and its origin
    // must come from saved storage, with no in-memory tab or pin state.
    const storage = app.storage();
    expect(!!storage['moga.project']).toBe(true);
    app = await open('./tsx-follow-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { ...storage, 'moga.launcher': 'off' },
    });
    await app.waitFor(next, { timeout: 20000 });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    expect(app.accessibility(next)?.label).toBe('主合成');
    expect(savedPins()).toEqual([{ kind: 'tsx', name: 'compositions/intro.tsx', origin }]);
    await app.keyboard.press('f8');
    await app.waitUntil(() => app.accessibility(next)?.selected === false);
    await app.press(next);
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.keyboard.press('f7');
    await app.waitFor(next, { state: 'gone', timeout: 10000 });
    await app.wait(500);
    expect(savedPins()).toEqual([]);
    await app.keyboard.press('f9');
    await app.waitUntil(() => !!app.storage()['test.remaining']);
    expect(JSON.parse(app.storage()['test.remaining']!)).toEqual([0, 0, 0, 0, 0, null, false]);
    expect(app.shows('id:error-notice')).toBe(false);
  }, 140000);
