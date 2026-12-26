// Groups on the timeline (docs/decisions/timeline.md#group-layer), on the web target: in `intro`, the stamp grouped with ⌘G
// is under a row of its own, which its chevron opens and closes; undone, the row is gone. Pictures land in
// out/studio-nsh/timeline-group-*.png. Against a running `moga serve` with the seeded demo (node scripts/studio-seed.ts):
// nsh test --target web test/timeline-group.test.tsx
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';
// MOGA's own keys on track compositions, which these steps press (剪映's are the default)
const MOGA_KEYS = JSON.stringify({ tracks: 'moga' });

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of THEMES)
  test(`layers grouped with mod+g get a group row that folds (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      storage: { 'moga.keys.presets': MOGA_KEYS, 'moga.settings': ZH },
    });
    await app.staged({ timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'intro');
    await app.waitFor('id:palette-row-composition:intro', { timeout: 5000 });
    await app.press('id:palette-row-composition:intro');
    await app.waitFor('id:tab-tsx-compositions/intro.tsx', { timeout: 5000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-head-row-stamp-a', { timeout: 10000 });
    await app.press('id:tsx-layer-stamp-a');
    await app.wait(300);
    await app.keyboard.press('mod+g');
    // the pick's feedback bar off the timeline
    await app.press('id:pick-close');
    await app.waitFor('id:timeline-head-row-group', { timeout: 10000 });
    await app.waitUntil(() => !app.shows('id:timeline-head-row-stamp-a'), { timeout: 5000 });
    await app.press('id:timeline-open-group');
    await app.waitFor('id:timeline-head-row-group/stamp-a', { timeout: 5000 });
    const [group, stamp] = [app.layout('id:timeline-head-row-group')!, app.layout('id:timeline-head-row-group/stamp-a')!];
    expect(stamp.y > group.y).toBe(true);
    await app.wait(600);
    await app.screenshot(out(`timeline-group-${colorScheme}`));
    await app.press('id:timeline-open-group');
    await app.waitUntil(() => !app.shows('id:timeline-head-row-group/stamp-a'), { timeout: 5000 });
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:timeline-head-row-group'), { timeout: 8000 });
    expect(app.shows('id:timeline-head-row-stamp-a')).toBe(true);
  }, 120000);
