// The onboarding: from the start screen's sample project, seven tasks (the first, the rail's panels, is watched only). In each a pointer does the task on the real Studio (a new composition
// really opens, a circled part of the frame really holds a stretch, the feedback is really saved, the file is really imported), then
// it is the person's turn and the guide waits until they did it too.
// Against `moga serve` on its default port with the demo project (scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
type App = Awaited<ReturnType<typeof open>>;
const TITLES: Record<string, string> = {
  panels: '认识左边的面板',
  composition: '新建一个合成',
  range: '框选一处，再定它的时间段',
  feedback: '给一条反馈',
  chat: '发一条消息，等 AI 回复',
  mention: '@ 一个素材，让 AI 用上它',
};

/** Waits for the person's turn in the task `id` (or that task to be done or passed over). */
async function turn(app: App, id: string, timeout = 30000) {
  await app.waitFor(`id:guide-step-${id} >> text:${TITLES[id]}`, { timeout });
  await app.waitFor('id:guide-replay', { timeout });
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`onboarding: watch each task, then do one yourself (${colorScheme})`, async () => {
    // a first launch: the start screen, where the sample project is the way in
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.setup': 'done' },
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
    });
    await app.waitFor('id:launcher', { timeout: 20000 });
    await app.wait(2500); // the launch's zoom
    await app.screenshot(out(`onboarding-launcher-${colorScheme}`));
    // the tasks run in a copy of the sample project, opened in this window
    await app.waitFor('id:explore-open-sample', { timeout: 20000 });
    await app.press('id:explore-open-sample');
    await app.waitFor('id:tab-composition-promo', { timeout: 20000 });
    await app.waitFor('id:guide-intro');
    expect(app.shows('id:launcher')).toBe(false);
    await app.screenshot(out(`onboarding-intro-${colorScheme}`));
    await app.press('id:guide-start');

    // 0: the rail's panels: a switch dragged out puts the library right of the preview, a press flashes it, and its
    // header is where it closes; the library goes away again once the demo is over
    await app.waitFor(`id:guide-step-panels >> text:${TITLES.panels}`, { timeout: 10000 });
    await app.waitFor('id:panel-library', { timeout: 20000 });
    expect(app.layout('id:panel-library')!.x).toBeGreaterThan(app.layout('id:stage-frame')!.x);
    await app.screenshot(out(`onboarding-0-panels-${colorScheme}`));
    await app.waitFor('id:guide-step-composition', { timeout: 30000 });
    await app.waitUntil(() => !app.shows('id:panel-library'), { timeout: 5000 });

    // 1: the pointer makes a composition; it opens as a tab
    await app.waitFor('id:guide-action', { timeout: 10000 });
    await app.screenshot(out(`onboarding-1-demo-${colorScheme}`));
    await turn(app, 'composition');
    expect(app.shows('id:tab-composition-my-first-1')).toBe(true);
    await app.screenshot(out(`onboarding-1-yours-${colorScheme}`));
    await app.press('id:guide-next');

    // 2: Claude Code as the default agent (no turn of the person's: it is a setting)
    await app.waitFor('id:guide-step-range', { timeout: 20000 });
    // 3: the pointer circles part of the frame: the selection toolbar's time bar gets its handles
    await app.waitFor('id:toolbar-range-to', { timeout: 20000 }).catch(async (e) => {
      await app.screenshot(out('debug'));
      throw e;
    });
    await app.screenshot(out(`onboarding-3-demo-${colorScheme}`));
    await turn(app, 'range');
    // the person's own circle, then its stretch pulled longer on the toolbar's bar, ends the task
    await app.press('label:取消选中 >> nth=0').catch(() => undefined);
    await app.drag('id:inspector', { x: 80, y: 60 });
    await app.hover('id:toolbar-range');
    await app.waitFor('id:toolbar-range-to', { timeout: 5000 });
    await app.drag('id:toolbar-range-to', { x: 60 });
    // 做到了 shows for 1.4 s, about as long as the web target's drag takes: by the time it returns the guide may be
    // on the next task already, which also says the task was done (only the person's change ends their turn)
    await app.waitUntil(() => app.shows('id:guide-card >> text:做到了') || app.shows('id:guide-step-feedback >> text:给一条反馈'), { timeout: 5000 });
    if (app.shows('id:guide-card >> text:做到了')) await app.screenshot(out(`onboarding-3-done-${colorScheme}`));

    // 4: a box on the frame, 👎, a sentence, saved
    await app.waitFor('id:marquee', { timeout: 20000 });
    await app.screenshot(out(`onboarding-4-marquee-${colorScheme}`));
    await app.waitFor('id:feedback-draft', { timeout: 20000 });
    await turn(app, 'feedback');
    await app.press('id:guide-next');

    // 5: a message to the agent, answered (or passed over where no agent is ready)
    await app.waitFor('id:guide-step-chat', { timeout: 10000 });
    await app.waitFor('id:messages >> text:把开头那张明信片图片做成寄到桌上一样的入场：从下面斜着滑进来，落下时轻轻转正', { timeout: 30000 });
    // the real agent works for a while; the caption follows its steps. Watching all of it is optional
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('AI 在改，已经做了') || t === 'AI 回复了。'), { timeout: 60000 });
    await app.screenshot(out(`onboarding-5-sent-${colorScheme}`));
    if (app.shows('id:guide-skip-step')) await app.press('id:guide-skip-step');
    else await turn(app, 'chat').then(() => app.press('id:guide-next'));

    // 6: a picture @-mentioned by name in the composer becomes a chip, and the agent is asked to use it
    await app.waitFor('id:guide-step-mention', { timeout: 20000 });
    await app.waitFor('id:option-media:media/desk.webp', { timeout: 330000 });
    await app.screenshot(out(`onboarding-6-at-${colorScheme}`));
    // picked, it is a chip; the sentence goes on after it
    await app.waitFor('id:composer >> label:引用 desk.webp', { timeout: 20000 });
    await new Promise((r) => setTimeout(r, 1500));
    await app.screenshot(out(`onboarding-6-chip-${colorScheme}`));
    await app.waitUntil(() => app.texts().some((t) => t.includes('放到结尾那一幕，铺在 logo 后面，做成淡淡的背景')), { timeout: 30000 });
    expect(app.texts().some((t) => t.includes('desk.webp'))).toBe(true);
    if (app.shows('id:guide-skip-step')) await app.press('id:guide-skip-step');
    else await turn(app, 'mention').then(() => app.press('id:guide-next'));
    await app.waitFor('id:guide-finish', { timeout: 10000 });
    await app.screenshot(out(`onboarding-finished-${colorScheme}`));
    await app.press('id:guide-finish');
    expect(app.shows('id:guide')).toBe(false);
  }, 900000);
