// The element list in a compare tab, on the web target: a version that changed one element, added one and removed one
// colours their rows (changed amber, added green, removed red: the same fills as the outlines on the frames), lists the
// removed one after the rest where it cannot be pressed, leaves unchanged rows as they are, and leaving the compare tab
// clears all of it. Pictures land in out/studio-nsh/diff-rows-*.png.
// Against a running `moga serve` on its default port: nsh test --target web test/diff-rows.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
type App = Awaited<ReturnType<typeof open>>;
const fill = (app: App, id: string) => app.viewStyle(`id:${id}`)?.backgroundColor;
const clear = (c: string | null | undefined) => !c || c === 'transparent' || /rgba\(0, 0, 0, 0\)|#0{8}/.test(c);

for (const colorScheme of ['light', 'dark'] as const)
  test(`a version's changes colour the element list and the outlines (${colorScheme})`, async () => {
    const app = await open('./diff-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ width: 240 }) },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    // the project is shared with the other tests: the demo composition goes again whatever happens
    try {
      await app.waitFor('id:compare-side', { timeout: 20000 });
      await app.waitFor('id:element-row-changed-diff-card', { timeout: 15000 });

      // one row per status, each in its own colour; the unchanged one as it is
      for (const id of ['element-row-changed-diff-card', 'element-row-added-diff-new', 'element-row-removed-diff-old']) {
        expect(app.shows(`id:${id}`)).toBe(true);
        expect(clear(fill(app, id))).toBe(false);
      }
      const colours = new Set(['changed-diff-card', 'added-diff-new', 'removed-diff-old'].map((k) => fill(app, `element-row-${k}`)));
      expect(colours.size).toBe(3);
      expect(app.shows('id:element-row-plain-diff-title')).toBe(true);
      expect(clear(fill(app, 'element-row-plain-diff-title'))).toBe(true);
      // the removed one comes after the rest
      expect(app.layout('id:element-row-diff-old')!.y).toBeGreaterThan(app.layout('id:element-row-diff-new')!.y);
      // the counts over the rows
      for (const s of ['changed', 'added', 'removed']) expect(app.shows(`id:element-diff-${s}`)).toBe(true);

      // outlined on the frames in the same colours: changed on both, added after, removed before
      await app.waitUntil(() => app.count('id:compare-mark-after-changed') > 0 && app.count('id:compare-mark-after-added') > 0, {
        timeout: 25000,
      });
      await app.waitUntil(() => app.count('id:compare-mark-before-removed') > 0, { timeout: 25000 });
      // what a side lacks is not outlined there
      expect(app.count('id:compare-mark-before-added')).toBe(0);
      expect(app.count('id:compare-mark-after-removed')).toBe(0);
      for (const s of ['changed', 'added']) expect(fill(app, `compare-mark-after-${s}-tab >> nth=0`)).toBe(fill(app, `element-diff-${s}`));
      expect(fill(app, 'compare-mark-before-removed-tab >> nth=0')).toBe(fill(app, 'element-diff-removed'));
      await app.screenshot(out(`diff-rows-${colorScheme}`));

      // the removed one cannot be pressed: nothing is picked
      expect(app.enabled('id:element-row-diff-old')).toBe(false);
      const removedFill = fill(app, 'element-row-removed-diff-old');
      await app.press('id:element-row-diff-old').catch(() => {});
      await app.wait(500);
      expect(fill(app, 'element-row-removed-diff-old')).toBe(removedFill);
      expect(fill(app, 'compare-mark-after-changed-tab >> nth=0')).toBe(fill(app, 'element-diff-changed'));
      // resting on it still outlines where it was, on the before frame
      await app.hover('id:element-row-diff-old');
      await app.waitUntil(() => app.count('id:compare-mark-before-removed') > 0, { timeout: 5000 });

      // a changed one picks as usual (a compare tab has no selection toolbar): its row fills fully, and its outline
      // stays strong while the others go soft
      await app.press('id:element-row-diff-card');
      await app.waitUntil(() => fill(app, 'element-row-changed-diff-card') === fill(app, 'element-diff-changed'), { timeout: 3000 });
      await app.waitUntil(() => fill(app, 'compare-mark-after-added-tab >> nth=0') !== fill(app, 'element-diff-added'), { timeout: 3000 });
      expect(fill(app, 'compare-mark-after-changed-tab >> nth=0')).toBe(fill(app, 'element-diff-changed'));
      await app.wait(500);
      await app.screenshot(out(`diff-rows-picked-${colorScheme}`));
      await app.keyboard.press('escape');
      await app.wait(300);

      // only what changed
      await app.press('id:element-diff-only');
      await app.wait(300);
      expect(app.shows('id:element-row-diff-title')).toBe(false);
      expect(app.shows('id:element-row-diff-card')).toBe(true);
      await app.press('id:element-diff-only');
      await app.waitFor('id:element-row-diff-title', { timeout: 3000 });

      // out of the compare tab: no colours, no removed row, no counts
      await app.press('id:tab-handle-composition-diff-demo');
      await app.waitFor('id:element-row-diff-card', { timeout: 5000 });
      await app.wait(500);
      expect(app.shows('id:element-row-changed-diff-card')).toBe(false);
      expect(app.shows('id:element-row-added-diff-new')).toBe(false);
      expect(app.shows('id:element-row-diff-old')).toBe(false);
      expect(app.shows('id:element-diff-summary')).toBe(false);
      expect(clear(fill(app, 'element-row-plain-diff-card'))).toBe(true);
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 150000);
