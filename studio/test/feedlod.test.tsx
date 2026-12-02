// Feedback by level of detail: the timeline's feedback lane is one row, overlapping chips gather into a chip of counts
// that zooms in on them; what was said about one element sits on that element's block, not on the lane.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`feedback level of detail ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:comments-lane', { timeout: 20000 });
    await app.wait(600);
    // one row
    expect(app.layout('id:comments-lane')!.height).toBeLessThan(40);
    // a finding about the cards sits on their block, not on the lane
    const lane = app.layout('id:comments-lane')!;
    const card = app.layout('id:part-team-card2')!;
    await app.screenshot(out(`feed-lod-${colorScheme}`));
    expect(card.y).toBeGreaterThan(lane.y + lane.height);
    // a stretch is a chip from its start to the next chip
    await app.waitFor('label:批注：标题出现太慢');
    // a finding and a mark said at the same moment gather; zooming cannot part them, so pressing them lists them to pick
    await app.press('id:feed-cluster-2.20');
    await app.waitFor('id:feed-chooser', { timeout: 5000 });
    expect(app.shows('id:chooser-zoom')).toBe(false);
    expect(app.layout('id:comments-lane')!.height).toBeLessThan(40);
    // the finding on the logo is on the logo's block
    await app.wait(400);
    await app.screenshot(out(`feed-lod-chooser-${colorScheme}`));
    await app.press('id:feed-chooser >> label:AI 评审：标题停太久，最后半秒画面是死的，提前接下一个动作');
    await app.waitFor('id:finding-agree', { timeout: 5000 });
    await app.press('label:AI 评审：结尾 logo 太小，看不清');
    await app.waitFor('id:finding-agree', { timeout: 5000 });
    await app.screenshot(out(`feed-lod-clip-${colorScheme}`));
  }, 90000);
