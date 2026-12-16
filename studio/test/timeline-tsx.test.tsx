// A composition in TSX on the timeline (features/timeline-tree.ts, docs/decisions/nodes.md TB9), on the web target: its
// layers are rows; a layer's chevron opens its values and its nodes, in the order written; a node's chevron opens its
// values, and a value's diamond writes a keyframe on the node (set_param), then takes it away; a layer's row switches
// (eye, solo, lock) write its attributes (set_layers). Pictures land in out/studio-nsh/timeline-tsx-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>`
// on its default port: nsh test --target web test/timeline-tsx.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const top = (app: Awaited<ReturnType<typeof open>>, id: string) => app.layout(`id:timeline-head-row-${id}`)!.y;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a composition in TSX: a layer opens into its nodes, a node into its values (${colorScheme})`, async () => {
    const app = await open('./timeline-tsx-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1300,
      colorScheme,
      network: 'live',
      storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('f6');
    await app.waitFor('id:tsx-phase-ready', { timeout: 10000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-head-row-title', { timeout: 10000 });
    // closed: the layers alone
    for (const id of ['dots', 'title', 'badge']) expect(app.shows(`id:timeline-head-row-${id}`)).toBe(true);
    expect(app.shows('id:timeline-head-row-title/plate')).toBe(false);

    // the title layer opened: its values (its opacity has keyframes), then its nodes in the order written
    await app.press('id:timeline-open-title');
    await app.waitFor('id:timeline-head-row-title/plate', { timeout: 10000 });
    await app.waitFor('id:timeline-key-head-title-opacity', { timeout: 10000 });
    const order = ['title/plate', 'title/words', 'title/title-draw', 'title/title-shadow', 'title/title-glow', 'title/title-out'];
    for (let i = 1; i < order.length; i++) expect(top(app, order[i - 1]!) < top(app, order[i]!)).toBe(true);
    expect(app.shows('id:timeline-head-row-badge/bar')).toBe(false);

    // the plate node opened: its values; h's diamond writes a keyframe at the playhead on the node
    await app.press('id:timeline-open-title/plate');
    await app.waitFor('id:timeline-key-head-title/plate-h', { timeout: 10000 });
    // the web target's preview cannot start its engine worker: its notice would cover the lowest rows
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    await app.press('id:timeline-key-toggle-title/plate-h');
    try {
      await app.waitUntil(() => app.accessibility('id:timeline-key-toggle-title/plate-h')?.selected === true, { timeout: 10000 });
      await app.wait(400);
      await app.screenshot(out(`timeline-tsx-${colorScheme}`));
    } finally {
      // taken away again, so the project shared with other runs ends as it began
      await app.press('id:timeline-key-toggle-title/plate-h');
      await app.waitUntil(() => app.accessibility('id:timeline-key-toggle-title/plate-h')?.selected === false, { timeout: 10000 });
    }
    // closed again: its nodes go with it
    await app.press('id:timeline-open-title');
    await app.waitUntil(() => !app.shows('id:timeline-head-row-title/plate'), { timeout: 5000 });
  });

for (const colorScheme of ['light', 'dark'] as const)
  test(`a composition in TSX: a layer's row switches turn it off, solo and lock it (${colorScheme})`, async () => {
    const app = await open('./timeline-tsx-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1300,
      colorScheme,
      network: 'live',
      storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('f6');
    await app.waitFor('id:tsx-phase-ready', { timeout: 10000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-head-row-title', { timeout: 10000 });
    for (const k of ['off', 'solo', 'locked']) expect(app.shows(`id:timeline-${k}-title`)).toBe(true);
    // nothing in this composition plays sound: no row has a mute switch
    expect(app.shows('id:timeline-muted-title')).toBe(false);
    const on = (k: string) => app.accessibility(`id:timeline-${k}-title`)?.selected === true;
    const shown = () => app.accessibility('id:timeline-off-badge')?.label !== '显示';
    // one switch at a time, each waited for: a press toggles the switch as the rows last read it
    const turn = async (k: string, to: boolean) => {
      if (on(k) === to) return;
      await app.press(`id:timeline-${k}-title`);
      await app.waitUntil(() => on(k) === to, { timeout: 10000 });
    };
    const show = async (to: boolean) => {
      if (shown() === to) return;
      await app.press('id:timeline-off-badge');
      await app.waitUntil(() => shown() === to, { timeout: 10000 });
    };
    try {
      await turn('solo', true);
      await turn('locked', true);
      await show(false);
      if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
      await app.wait(400);
      await app.screenshot(out(`timeline-tsx-switches-${colorScheme}`));
    } finally {
      // turned back, so the project shared with other runs ends as it began
      await turn('solo', false);
      await turn('locked', false);
      await show(true);
    }
  });
