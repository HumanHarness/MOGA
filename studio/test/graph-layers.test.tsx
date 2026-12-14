// Several layers picked (features/tsx-layers-header.tsx, issue 1243), on the web target: a box drawn on the
// composition's graph picks the layers it touches; the layer list then shows a chip per layer and only the transform
// they share, 混合 where they differ, and a drag on a shared value adds the same amount to each in one set_tsx_attrs.
// Pictures land in out/studio-nsh/graph-layers-*.png. Against `moga serve --project <a copy of examples/tobs with
// engine/fixture/source/layers.tsx as compositions/layers.tsx>` on its default port: nsh test --target web test/graph-layers.test.tsx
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

const centre = (app: App, sel: string) => {
  const l = app.layout(sel)!;
  return { x: l.x + l.width / 2, y: l.y + l.height / 2 };
};

/** A picture without the preview's notice over it (this machine has no GPU for the preview). */
async function shot(app: App, name: string) {
  if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
  await app.wait(200);
  await app.screenshot(out(name));
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`several layers picked: their shared transform, mixed where it differs, moved in one write (${colorScheme})`, async () => {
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
    await shot(app, `graph-layers-before-${colorScheme}`);

    // the composition's boxes, left to right; a box drawn from the background's middle to one of them picks it and
    // those right of it (Shift and ⌘/Ctrl on a press are checked in test/graph-gesture.test.ts: the web target holds no key)
    const LAYERS = ['badge', 'title', 'dots'];
    const order = [...LAYERS].sort((a, b) => app.layout(`id:graph-layer-${a}`)!.x - app.layout(`id:graph-layer-${b}`)!.x);
    const sf = app.layout('id:graph-surface')!;
    const from = { x: sf.x + sf.width / 2, y: sf.y + sf.height / 2 };
    const pickTo = async (box: string) => {
      const to = centre(app, `id:graph-layer-${box}`);
      await app.drag('id:graph-surface', { x: to.x - from.x, y: to.y - from.y });
    };
    const two = order.slice(1);
    await pickTo(order[1]!);
    await app.waitFor('id:tsx-layers');
    for (const l of LAYERS) expect(app.shows(`id:graph-layer-${l}-picked`)).toBe(two.includes(l));
    for (const l of LAYERS) expect(app.layout(`id:tsx-layers-chip-${l}`) !== null).toBe(two.includes(l));
    expect(app.texts()).toContain('2 个图层');
    expect(app.texts()).toContain('混合');
    await shot(app, `graph-layers-two-${colorScheme}`);

    // all three: x and y differ in them; rotate (an expression in badge) and opacity (keyframes in title) are not shared
    await pickTo(order[0]!);
    await app.waitFor('id:tsx-layers-chip-' + order[0]);
    expect(app.texts()).toContain('3 个图层');
    expect(app.layout('id:tsx-layers-x') !== null).toBe(true);
    expect(app.layout('id:tsx-layers-y') !== null).toBe(true);
    expect(app.layout('id:tsx-layers-rotate')).toBe(null);
    expect(app.layout('id:tsx-layers-opacity')).toBe(null);

    // y dragged: each layer moves by the same amount, in one set_tsx_attrs
    const writes = () => app.requests().filter((r) => r.url.includes('/api/ops/set_tsx_attrs'));
    const before = writes().length;
    await app.drag('id:tsx-layers-y-field', { x: 60, y: 0 });
    await app.waitUntil(() => writes().length === before + 1);
    await app.wait(300);
    expect(writes().length).toBe(before + 1);
    const sets = (JSON.parse(writes().at(-1)!.body!) as { sets: { element: string; attr: string; value: string }[] }).sets;
    const was: Record<string, number> = { badge: 360, title: 360, dots: 600 };
    expect(sets.map((s) => s.element).sort()).toEqual([...LAYERS].sort());
    const moved = sets.map((s) => +s.value.slice(1, -1) - was[s.element]!);
    expect(moved[0]).not.toBe(0);
    for (const m of moved) expect(+m.toFixed(4)).toBe(+moved[0]!.toFixed(4));
    await app.waitFor('id:tsx-phase-ready');
    await shot(app, `graph-layers-moved-${colorScheme}`);

    // put back: typed, each layer set to its own again is not one value; so y is put back by the same drag the other way
    await app.drag('id:tsx-layers-y-field', { x: -60, y: 0 });
    await app.waitUntil(() => writes().length === before + 2);
    const back = (JSON.parse(writes().at(-1)!.body!) as { sets: { element: string; value: string }[] }).sets;
    for (const s of back) expect(+(+s.value.slice(1, -1)).toFixed(4)).toBe(was[s.element]);
  });
