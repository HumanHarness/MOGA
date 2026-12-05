// Where something was said, on the play bar: a tick over the track for each comment and good / bad mark of the
// composition shown; pressing one takes the playhead there and opens it on the preview, with its thread.
// nsh test --target web test/playbar-ticks.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { quiet } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
// the seeded teaser's comment on the title (0 – 2.67 s) and its bad mark on a frame at 2.2 s
const NOTE = 'label:标题出现太慢';
const MARK = 'label:标题停太久，最后半秒画面是死的';

for (const colorScheme of ['light', 'dark'] as const)
  test(`the play bar marks what was said, and a tick opens it (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1920,
      height: 1080,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.waitFor(`id:playbar-ticks >> ${NOTE}`, { timeout: 5000 });
    expect(app.shows(`id:playbar-ticks >> ${MARK}`)).toBe(true);
    // each tick sits over its moment on the bar
    const bar = app.layout('id:playbar')!;
    const tick = app.layout(`id:playbar-ticks >> ${MARK}`)!;
    expect(tick.x + tick.width / 2).toBeGreaterThan(bar.x);
    expect(tick.y + tick.height).toBeLessThanOrEqual(bar.y + bar.height / 2);
    await app.screenshot(out(`playbar-ticks-${colorScheme}`));
    // a pause over the bar says how time moves in the preview
    await app.hover('id:playbar');
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('拖动进度条，或在画面外的空白处按住左右拖动')), { timeout: 3000 });
    await app.screenshot(out(`playbar-hint-${colorScheme}`));
    // the playhead elsewhere first, so the press is seen to move it
    await quiet(app);
    await app.clear('id:clock');
    await app.type('id:clock', '5');
    await app.submit('id:clock');
    await app.press(`id:playbar-ticks >> ${NOTE}`);
    await app.waitFor('id:said-card >> id:note-focus', { timeout: 5000 });
    // on the preview, above the play bar, not in a panel
    const card = app.layout('id:said-card')!;
    expect(card.y + card.height).toBeLessThanOrEqual(app.layout('id:playbar')!.y);
    await app.waitUntil(() => parseFloat(app.value('id:clock') ?? '9') < 0.05, { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`playbar-ticks-open-${colorScheme}`));
    await app.press('id:said-close');
    await app.waitUntil(() => !app.shows('id:said-card'), { timeout: 3000 });
  }, 60000);
