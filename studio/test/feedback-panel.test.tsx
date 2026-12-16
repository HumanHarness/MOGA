// 批注, 反馈's side of every piece of feedback (docs/decisions/feedback.md §10, F7): in time order, filtered by 未解决 /
// 已解决 / 已失效 / 全部 and to what is picked; a row opens its card over the frame. nsh test --target web
// test/feedback-panel.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts): its teaser has a lapsed
// comment (on cta, deleted since) and a mark on team.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const LAPSED = '按钮按下的时候形状来回变形';
for (const colorScheme of ['light', 'dark'] as const)
  test(`the 批注 panel lists feedback by state and by pick (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.press('id:rail-chat');
    await app.press('id:hub-feedback');
    await app.waitFor('id:feedback-panel', { timeout: 10000 });
    // 未解决: what still waits, the lapsed one not among it
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('标题出现太慢')), { timeout: 5000 });
    expect(app.texts().some((t) => t.startsWith(LAPSED))).toBe(false);
    await app.wait(300);
    await app.screenshot(out(`feedback-panel-${colorScheme}`));
    // 已失效: the comment whose element is gone
    await app.press('id:feedback-filter-lapsed');
    await app.waitUntil(() => app.texts().some((t) => t.startsWith(LAPSED)), { timeout: 3000 });
    expect(app.texts().some((t) => t.startsWith('标题出现太慢'))).toBe(false);
    await app.screenshot(out(`feedback-panel-lapsed-${colorScheme}`));
    // 全部: both, in time order
    await app.press('id:feedback-filter-all');
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('标题出现太慢')) && app.texts().some((t) => t.startsWith(LAPSED)), { timeout: 3000 });
    const texts = app.texts();
    expect(texts.findIndex((t) => t.startsWith('标题出现太慢'))).toBeLessThan(texts.findIndex((t) => t.startsWith(LAPSED)));
    // about the pick: team picked on the timeline, only what is about team (its mark) stays
    await app.press('id:feedback-filter-open');
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-team', { timeout: 10000 });
    await app.drag('id:timeline-clip-team', { x: 0, y: 0 });
    await app.waitFor('id:pick-toolbar', { timeout: 5000 });
    await app.press('id:feedback-about-pick');
    await app.waitUntil(() => !app.texts().some((t) => t.startsWith('标题出现太慢')), { timeout: 3000 });
    expect(app.texts().some((t) => t.startsWith('三张卡片依次弹出'))).toBe(true);
    await app.screenshot(out(`feedback-panel-pick-${colorScheme}`));
    await app.press('id:feedback-about-pick');
    await app.keyboard.press('escape');
    // a row opens it in the panel, not over the frame: what it is about and its thread; back to the list
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('标题出现太慢')), { timeout: 3000 });
    await app.press('id:feedback-list >> label:标题出现太慢');
    await app.waitFor('id:feedback-unfolded', { timeout: 5000 });
    await app.press('id:feedback-open-thread');
    await app.waitFor('id:feedback-detail', { timeout: 5000 });
    expect(app.shows('id:said-card')).toBe(false);
    await app.wait(300);
    await app.screenshot(out(`feedback-panel-detail-${colorScheme}`));
    await app.press('id:feedback-back');
    await app.waitFor('id:feedback-list', { timeout: 3000 });
  }, 90000);
