// Group layers on the timeline (docs/decisions/timeline.md#group-layer), on the web target: in `intro`, the headline grouped
// with ⌘G gets a group row over it, the kicker dragged into its row joins it, a bar spans both, and its chevron folds
// them away. Pictures land in out/studio-nsh/timeline-group-*.png. Against a running `moga serve` with the seeded demo
// (node scripts/studio-seed.ts): nsh test --target web test/timeline-group.test.tsx (it undoes what it wrote).
import { expect, open, test } from 'nsh/test';
// MOGA's own keys on track compositions, which these steps press (剪映's are the default)
const MOGA_KEYS = JSON.stringify({ tracks: 'moga' });

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const LANE = 32;

for (const colorScheme of ['light', 'dark'] as const)
  test(`layers grouped with mod+g get a group row that folds (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.keys.presets': MOGA_KEYS, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'intro');
    await app.waitFor('id:palette-row-composition:intro', { timeout: 5000 });
    await app.press('id:palette-row-composition:intro');
    await app.waitFor('id:tab-composition-intro', { timeout: 5000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-head-row-headline', { timeout: 10000 });
    await app.press('id:element-row-headline');
    await app.wait(300);
    await app.keyboard.press('mod+g');
    // the pick's feedback bar off the timeline
    await app.press('id:pick-close');
    await app.waitFor('id:timeline-head-group-g1', { timeout: 10000 });
    // the kicker, dragged up into the headline's row, joins its group
    await app.drag('id:timeline-clip-kicker', { x: 0, y: -LANE });
    await app.waitUntil(() => app.texts().some((t) => t.includes('2 个图层')), { timeout: 8000 });
    expect(app.layout('id:timeline-group-bar-g1')).not.toBeNull();
    // the group's row sits right over its layers
    const group = app.layout('id:timeline-head-group-g1')!;
    const headline = app.layout('id:timeline-head-row-headline')!;
    expect(headline.y > group.y).toBe(true);
    await app.wait(600);
    await app.screenshot(out(`timeline-group-${colorScheme}`));
    await app.press('id:timeline-group-fold-g1');
    await app.waitUntil(() => app.layout('id:timeline-head-row-headline') === null, { timeout: 5000 });
    expect(app.layout('id:timeline-head-row-kicker')).toBeNull();
    await app.wait(300);
    await app.screenshot(out(`timeline-group-folded-${colorScheme}`));
    await app.press('id:timeline-group-fold-g1');
    await app.keyboard.press('mod+z');
    await app.wait(600);
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => app.layout('id:timeline-head-group-g1') === null, { timeout: 8000 });
  }, 120000);
