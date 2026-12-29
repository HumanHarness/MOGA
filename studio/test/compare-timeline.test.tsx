// The timeline panel while its tab compares two versions (features/timeline-compare.tsx,
// docs/decisions/timeline.md#compare): each row says what the change did to it and where it was, the header counts,
// filters and steps through the changes, the before side plays the same content, and a row takes its change back. On a
// track composition and a layer composition. Pictures land in out/studio-nsh/compare-timeline-*.png.
// Against `moga serve --project <node scripts/studio-seed.ts>` on its default port:
// nsh test --target web test/compare-timeline.test.tsx
import { expect, test, type App } from 'nsh/test';
import { open, THEMES, type Studio } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
/** Whether a platform draws the app: without one its picture is empty. */
const drawn = async (app: Studio) => (await app.screenshot()).length > 0;
const start = async (colorScheme: 'light' | 'dark', key: 'f6' | 'f7', late = false) => {
  const app = await open('./compare-timeline-entry.tsx', { locale: 'zh-CN', width: 1600, height: 1200, colorScheme, storage: { 'moga.settings': ZH } });
  await app.waitFor('id:rail-timeline', { timeout: 60000 });
  await app.waitFor('id:clock', { timeout: 30000 });
  await app.press('id:rail-timeline');
  if (late) await app.keyboard.press('f8');
  await app.keyboard.press(key);
  await app.waitFor('id:timeline-compare', { timeout: 30000 });
  await app.wait(500);
  // a machine without the engine's page draws no frames, and says so over the lowest rows
  if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
  // where a platform draws them, both frames with their words
  if (await drawn(app)) {
    await app.waitUntil(() => !app.texts().some((t) => t.startsWith('加载中')), { timeout: 30000 });
    await app.wait(5000);
  }
  return app;
};
const badge = (app: App, id: string, kind: string) => app.layout(`id:timeline-compare-badge-${id}-${kind}`) !== null;
const said = (app: App, id: string) => app.accessibility(`id:timeline-compare-press-after-${id}`)?.label ?? '';
const count = (app: App, kind: string) => app.accessibility(`id:timeline-compare-count-${kind}`)?.label ?? '';

for (const colorScheme of THEMES) {
  test(`a track composition compared: what was put in, changed, moved, taken out and only shifted (${colorScheme})`, async () => {
    const app = await start(colorScheme, 'f6');
    // nothing here edits
    expect(app.shows('id:timeline-add')).toBe(false);
    expect(badge(app, 'shots/street', 'added')).toBe(true);
    expect(badge(app, 'words/headline', 'changed')).toBe(true);
    expect(said(app, 'words/headline')).toContain('入点 −0.3s');
    expect(said(app, 'words/headline')).toContain('120→168');
    expect(said(app, 'marks/slogan')).toContain('文字→标识');
    expect(app.shows('id:timeline-compare-inserted')).toBe(true);
    // shifted ones are left out at first; their count puts them on
    expect(badge(app, 'shots/city', 'follows')).toBe(false);
    await app.press('id:timeline-compare-count-follows');
    await app.waitFor('id:timeline-compare-badge-shots/city-follows', { timeout: 3000 });
    expect(said(app, 'shots/city')).toContain('+1.2s');
    await app.screenshot(out(`compare-timeline-tracks-${colorScheme}`));

    // lined up by content, the old place of what only shifted is where it is; by the clock, 1.2 s before it
    const left = (side: string, id: string) => app.layout(`id:timeline-compare-${side}-${id}`)!.x;
    expect(Math.abs(left('before', 'shots/city') - left('after', 'shots/city'))).toBeLessThan(2);
    await app.press('id:align-content');
    await app.waitUntil(() => left('before', 'shots/city') < left('after', 'shots/city') - 10, { timeout: 3000 });
    await app.press('id:align-content');

    // › goes through the changes in time order, on both frames and the panel
    const at = () => app.layout('id:timeline-compare-at') && app.texts().find((t) => /^[–\d]+ \/ \d+$/.test(t));
    const total = Number(at()!.split('/')[1]);
    await app.press('id:timeline-compare-next');
    await app.waitUntil(() => at() === `1 / ${total}`, { timeout: 3000 });
    await app.press('id:timeline-compare-prev');
    await app.waitUntil(() => at() === `${total} / ${total}`, { timeout: 3000 });
    // where a platform draws the frames, a press on something there looks at it: the headline, over the opening shot
    if (await drawn(app)) {
      await app.press('id:timeline-compare-press-after-shots/open');
      await app.waitFor('id:compare-mark-after-same', { timeout: 20000 });
      await app.drag('id:compare-frame-input >> nth=1', { x: 0, y: 0 });
      await app.waitFor('id:compare-mark-after-changed', { timeout: 20000 });
      expect(at()).toBe(`1 / ${total}`);
      await app.screenshot(out(`compare-timeline-picked-${colorScheme}`));
    }
    // one row: old places as a thin bar over the new ones
    await app.press('id:timeline-compare-drawing-one');
    await app.waitFor('id:timeline-compare-rail-words/headline', { timeout: 3000 });
    expect(app.shows('id:timeline-compare-before-words/headline')).toBe(false);
    await app.wait(300);
    await app.screenshot(out(`compare-timeline-tracks-one-${colorScheme}`));

    // the clip looked at opens its values, and is taken back from its track's row
    await app.press('id:timeline-compare-press-after-words/headline');
    await app.press('id:timeline-compare-open-words');
    await app.waitFor('id:timeline-compare-value-size', { timeout: 3000 });
    await app.press('id:timeline-compare-revert-words/headline');
    await app.waitFor('id:timeline-compare-reverted-words/headline', { timeout: 10000 });
  }, 120000);

  test(`a layer composition compared: only changed rows, a removed one at its place, values with both keyframes (${colorScheme})`, async () => {
    const app = await start(colorScheme, 'f7');
    const row = (id: string) => app.layout(`id:timeline-compare-row-${id}`) !== null;
    expect(row('title') && row('badge') && row('sticker') && row('card') && row('card/plate')).toBe(true);
    expect(row('inset')).toBe(true);
    expect(row('ground') || row('footer')).toBe(false);
    expect(app.shows('id:timeline-compare-before-sticker')).toBe(true);
    expect(app.shows('id:timeline-compare-rail-title')).toBe(true);
    expect(count(app, 'removed')).toContain('删除');
    await app.screenshot(out(`compare-timeline-layers-${colorScheme}`));

    await app.press('id:timeline-compare-open-title');
    await app.waitFor('id:timeline-compare-value-opacity', { timeout: 3000 });
    expect(app.count('id:timeline-compare-key-before')).toBe(2);
    expect(app.count('id:timeline-compare-key-after')).toBe(2);
    await app.wait(300);
    await app.screenshot(out(`compare-timeline-values-${colorScheme}`));

    // all rows, then a kind left out
    await app.press('id:timeline-compare-left-out');
    await app.waitUntil(() => row('ground') && row('footer'), { timeout: 3000 });
    await app.press('id:timeline-compare-only');
    await app.press('id:timeline-compare-count-added');
    await app.waitUntil(() => !row('badge'), { timeout: 3000 });
    await app.press('id:timeline-compare-count-added');

    // Delete edits nothing here
    const writes = () => app.requests().filter((r) => /delete|edit_elements/.test(r.url)).length;
    const before = writes();
    await app.press('id:timeline-compare-name-badge');
    await app.keyboard.press('backspace');
    await app.wait(500);
    expect(writes()).toBe(before);
    expect(row('badge')).toBe(true);

    // a composition placed here that changed inside opens in a tab of its own, under the same comparison
    await app.press('id:timeline-compare-nested-inset');
    await app.waitFor('id:timeline-compare-row-words', { timeout: 20000 });
    expect(said(app, 'words')).toContain('抢先看');
    expect(row('badge')).toBe(false);
  }, 120000);
}

test('the rows wait for what the change did, instead of saying nothing changed', async () => {
  const app = await start('light', 'f7', true);
  expect(app.shows('id:timeline-compare-row-title')).toBe(true);
}, 120000);
