// A layer's graph saved as a preset and applied to another layer (features/graph-presets.tsx, issue 1248), on the web
// target: dots' effects saved as presets/soft-warm.layer.tsx (replaced when a run before left it), listed as fitting title,
// and applied there: Output then takes the preset's last effect. Then both effects are deleted again,
// leaving title as it was. Pictures land in out/studio-nsh/graph-presets-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as
// compositions/layers.tsx>` on its default port: nsh test --target web test/graph-presets.test.tsx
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
  sizes: { root: [360, 1240], main: [380, 920] },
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
  test(`a layer's effects saved as a preset and applied to another layer (${colorScheme})`, async () => {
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
    // dots' effects saved as the preset soft-warm: one port, the picture (Pixel)
    await app.press('id:tsx-layer-dots');
    await app.waitFor('id:graph-box-dots-draw');
    await app.press('id:graph-presets-off');
    await app.waitFor('id:graph-presets');
    await app.type('id:graph-preset-name', 'soft-warm');
    await app.press('id:graph-preset-effects');
    await app.waitFor('id:graph-preset-effects-on');
    await app.press('id:graph-preset-save');
    await app.waitFor('id:graph-preset-soft-warm');
    expect(app.texts().some((t) => t.includes('presets/soft-warm.layer.tsx'))).toBe(true);

    // on title it fits (it takes title's picture): applied, its two effects come after title's own
    await app.press('id:tsx-layer-title');
    await app.waitFor('id:graph-box-title-glow');
    // title's own chain as it is, or with the effects a run before applied
    await app.waitFor('id:graph-preset-apply-soft-warm');
    await shot(app, `graph-presets-before-${colorScheme}`);
    await app.press('id:graph-preset-apply-soft-warm');
    await app.waitUntil(() => app.texts().some((t) => t.includes('已套用')));
    // a run before left them there: the ids are written anew, and said
    const last = 'dots-warm';
    await app.waitUntil(() => app.texts().some((t) => t.includes(last)));
    await app.press('id:graph-presets-on');
    // its two effects come after title's own: scrolled to with the hand (the web target presses nothing past its edge)
    await app.press('id:graph-hand-tool');
    for (let i = 0; i < 5 && !app.shows('id:graph-box-title-out'); i++) {
      await app.drag('id:graph-surface-title-hand', { x: -400, y: 0 });
      await app.wait(200);
    }
    await app.press('id:graph-hand-tool-on');
    await app.waitFor(`id:graph-box-${last}`);
    await app.waitFor('id:graph-box-title-out');
    expect(app.layout(`id:graph-wire-${last}-title-out-in`)).not.toBe(null);
    await shot(app, `graph-presets-after-${colorScheme}`);

    // the two effects deleted again (delete_nodes takes effects): Output takes title's own chain, and the file is as it was
    for (const id of ['dots-warm', 'dots-soft']) {
      await app.press(`id:graph-node-${id}`);
      await app.waitFor(`id:graph-node-${id}-picked`);
      await app.press('id:graph-delete');
      await app.waitUntil(() => !app.shows(`id:graph-box-${id}`));
    }
    await app.waitUntil(() => app.layout('id:graph-wire-title-glow-title-out-in') !== null);
  });
