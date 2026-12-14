// A layer's parent and matte in the composition's graph, said in its box and chosen from a list as well as drawn as a
// wire (features/graph-comp.tsx AttrChip, AttrMenu), on the web target: each chosen writes one set_tsx_attr, a parent
// that would loop is said and can not be chosen, and 无 takes it away. Pictures land in
// out/studio-nsh/graph-comp-attrs-*.png. Against `moga serve --project <a copy of examples/tobs with
// engine/fixture/source/layers.tsx as compositions/layers.tsx>` on its default port: nsh test --target web test/graph-comp-attrs.test.tsx
import { expect, open, test, type App } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const LAYOUT = JSON.stringify({
  layout: {
    t: 'split',
    id: 'root',
    axis: 'row',
    kids: [
      { t: 'stack', id: 'side', tabs: ['chat'] },
      {
        t: 'split',
        id: 'main',
        axis: 'col',
        kids: [
          { t: 'stack', id: 'top', tabs: ['preview'] },
          { t: 'stack', id: 'graph', tabs: ['graph'] },
        ],
      },
    ],
  },
  fronts: { graph: 'graph' },
  sizes: { root: [360, 1240], main: [600, 700] },
  homes: {},
  floating: [],
});

/** A picture without the preview's notice over it (this machine has no GPU for the preview). */
async function shot(app: App, name: string) {
  if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
  await app.wait(200);
  await app.screenshot(out(name));
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`a layer's parent and matte said in its box and chosen from a list (${colorScheme})`, async () => {
    const app = await open('./tsx-nodes-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1100,
      colorScheme,
      network: 'live',
      storage: {
        'moga.server': SERVER,
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.tabs': JSON.stringify({ width: 300 }),
        'moga.layout.v2': LAYOUT,
      },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('f6');
    await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    await app.waitFor('id:graph-layer-title');
    // each box says its parent and its matte: none of them has either
    for (const l of ['badge', 'title', 'dots']) {
      expect(app.shows(`id:graph-comp-parent-${l}-is-none`)).toBe(true);
      expect(app.shows(`id:graph-comp-matte-${l}-is-none`)).toBe(true);
    }
    const writes = () => app.requests().filter((r) => r.url.includes('/api/ops/set_tsx_attr')).length;

    // dots' parent pressed: the list, 无 checked; title chosen: written once, said in the box, its wire drawn
    await app.press('id:graph-comp-parent-dots');
    await app.waitFor('id:graph-comp-menu-parent-dots');
    await shot(app, `graph-comp-attrs-menu-${colorScheme}`);
    const w0 = writes();
    await app.press('id:graph-comp-pick-parent-title');
    await app.waitFor('id:graph-comp-parent-dots-is-title');
    expect(writes()).toBe(w0 + 1);
    expect(app.shows('id:graph-comp-menu-parent-dots')).toBe(false);
    await app.waitFor('id:graph-ref-title-dots-parent');

    // title's parent can not be dots now (the parents would loop): said, and it can not be chosen
    await app.press('id:graph-comp-parent-title');
    await app.waitFor('id:graph-comp-menu-parent-title');
    expect(app.texts().some((t) => t.includes('loop'))).toBe(true);
    await app.press('id:graph-comp-parent-title');
    await app.waitUntil(() => !app.shows('id:graph-comp-menu-parent-title'));

    // dots' matte: badge
    await app.press('id:graph-comp-matte-dots');
    await app.press('id:graph-comp-pick-matte-badge');
    await app.waitFor('id:graph-comp-matte-dots-is-badge');
    await shot(app, `graph-comp-attrs-after-${colorScheme}`);

    // both taken away again by 无: the file as it was
    await app.press('id:graph-comp-parent-dots');
    await app.press('id:graph-comp-pick-parent-none');
    await app.waitFor('id:graph-comp-parent-dots-is-none');
    await app.press('id:graph-comp-matte-dots');
    await app.press('id:graph-comp-pick-matte-none');
    await app.waitFor('id:graph-comp-matte-dots-is-none');
    expect(writes()).toBe(w0 + 4);
  });
