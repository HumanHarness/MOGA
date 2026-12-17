// Settling feedback from the 批注 panel (docs/decisions/feedback.md §5, §7, F9): resolving hides it from the feedback
// bar and lists it under 已解决, opening it again brings it back; lapsed feedback is resolved in one press. Each step
// is undone before the test ends, so the seeded demo stays as it was. nsh test --target web test/feedback-panel-settle.test.tsx,
// against a freshly seeded demo (node scripts/studio-seed.ts): its teaser has a comment on 0 – 2.67 s and a lapsed one.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const OPEN = '标题出现太慢';
const LAPSED = '按钮按下的时候形状来回变形';
type App = Awaited<ReturnType<typeof open>>;
const listed = (app: App, text: string) => app.texts().some((t) => t.startsWith(text));
/** Shows one filter's rows and waits for `text` among them; a press that lands while the list redraws is tried again. */
async function under(app: App, filter: string, text: string) {
  for (let tries = 0; ; tries++) {
    await app.press(`id:feedback-filter-${filter}`);
    const ok = await app
      .waitUntil(() => listed(app, text), { timeout: 2000 })
      .then(
        () => true,
        () => false,
      );
    if (ok) return;
    if (tries === 2) throw new Error(`"${text}" is not under ${filter}`);
  }
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`resolve hides feedback, opening it again shows it; lapsed is resolved in one press (${colorScheme})`, async () => {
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
    await app.waitUntil(() => listed(app, OPEN), { timeout: 5000 });
    expect(app.shows(`id:playbar-ticks >> label:${OPEN}`)).toBe(true);
    // resolved: off the bar and out of 未解决, under 已解决
    // (rows in time order: the comment from 0 s first)
    await app.press('id:feedback-list >> id:feedback-resolve >> nth=0');
    await app.waitUntil(() => !listed(app, OPEN), { timeout: 5000 });
    expect(app.shows(`id:playbar-ticks >> label:${OPEN}`)).toBe(false);
    await under(app, 'resolved', OPEN);
    await app.wait(300);
    await app.screenshot(out(`feedback-panel-settle-resolved-${colorScheme}`));
    // opened again: back on the bar
    await app.press(`id:feedback-list >> id:feedback-reopen >> nth=0`);
    await app.waitUntil(() => !listed(app, OPEN), { timeout: 5000 });
    await under(app, 'open', OPEN);
    await app.waitUntil(() => app.shows(`id:playbar-ticks >> label:${OPEN}`), { timeout: 5000 });
    // lapsed: one press resolves it; opened again, it is lapsed again
    await under(app, 'lapsed', LAPSED);
    await app.wait(300);
    await app.screenshot(out(`feedback-panel-settle-lapsed-${colorScheme}`));
    await app.press(`id:feedback-list >> id:feedback-resolve >> nth=0`);
    await app.waitUntil(() => !listed(app, LAPSED), { timeout: 5000 });
    await under(app, 'resolved', LAPSED);
    await app.press(`id:feedback-list >> id:feedback-reopen >> nth=0`);
    await app.waitUntil(() => !listed(app, LAPSED), { timeout: 5000 });
    await under(app, 'lapsed', LAPSED);
  }, 90000);
