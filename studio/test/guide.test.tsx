// The onboarding: from the start screen's sample project, six tasks (the first, the rail's panels, is watched only). In
// each a pointer does the task on the real Studio (a tab really opens, a click on the frame really picks, the play bar
// really moves, the comment is really saved), then it is the person's turn and the guide waits until they did it too.
// Against `moga serve` on its default port with the demo project (scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

import { openWords } from './words';
// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
type App = Awaited<ReturnType<typeof open>>;
const TITLES: Record<string, string> = {
  panels: '认识左边的面板',
  tabs: '预览里的标签页',
  pick: '在预览上点选',
  time: '移动时间',
  comment: '写一条批注',
  chat: '让 AI 来改',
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
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.waitFor('id:guide-intro');
    expect(app.shows('id:launcher')).toBe(false);
    await app.screenshot(out(`onboarding-intro-${colorScheme}`));
    await app.press('id:guide-start');

    // 0: the rail's panels: a switch dragged out puts the library right of the preview, a press flashes it, and Search
    // finds what is in the library; the library goes away again once the demo is over
    await app.waitFor(`id:guide-step-panels >> text:${TITLES.panels}`, { timeout: 10000 });
    await app.waitFor('id:panel-library', { timeout: 20000 });
    expect(app.layout('id:panel-library')!.x).toBeGreaterThan(app.layout('id:stage-frame')!.x);
    await app.screenshot(out(`onboarding-0-panels-${colorScheme}`));
    await app.waitFor(`id:guide-step-tabs >> text:${TITLES.tabs}`, { timeout: 30000 });
    await app.waitUntil(() => !app.shows('id:panel-library'), { timeout: 5000 });

    // 1: the film opens in a tab of its own from the tabs' +
    await app.waitFor('id:guide-action', { timeout: 10000 });
    await app.screenshot(out(`onboarding-1-demo-${colorScheme}`));
    await turn(app, 'tabs');
    await app.screenshot(out(`onboarding-1-yours-${colorScheme}`));
    await app.press('id:guide-next');

    // 2: a click on the frame picks, a box picks what it covers: the selection toolbar says what, over which stretch
    await app.waitFor(`id:guide-step-pick >> text:${TITLES.pick}`, { timeout: 20000 });
    await openWords(app, 20000);
    await app.waitFor('id:selection-toolbar', { timeout: 20000 });
    await app.screenshot(out(`onboarding-2-demo-${colorScheme}`));
    await turn(app, 'pick');
    // the person's own box ends the task
    await app.drag('id:inspector', { x: 80, y: 60 });
    await app.waitUntil(() => app.shows('id:guide-card >> text:做到了') || app.shows(`id:guide-step-time >> text:${TITLES.time}`), { timeout: 5000 });

    // 3: the play bar, then a sideways drag around the frame, moves time
    await app.waitFor(`id:guide-step-time >> text:${TITLES.time}`, { timeout: 10000 });
    await app.waitFor('id:guide-action', { timeout: 20000 });
    await app.screenshot(out(`onboarding-3-demo-${colorScheme}`));
    await turn(app, 'time');
    await app.screenshot(out(`onboarding-3-yours-${colorScheme}`));
    await app.press('id:guide-next');

    // 4: 批注 on the whole frame, 👎, a sentence, kept (not sent): the conversation shows the tour's sample answer, and
    // no agent turn runs
    await app.waitFor(`id:guide-step-comment >> text:${TITLES.comment}`, { timeout: 10000 });
    await app.waitUntil(() => (app.value('id:toolbar-draft') ?? '').length > 2, { timeout: 30000 });
    await app.screenshot(out(`onboarding-4-demo-${colorScheme}`));
    const sample = (t: string) => t.startsWith('（这是引导里的示例回答');
    await app.waitUntil(() => app.texts().some(sample), { timeout: 30000 });
    await app.wait(800);
    await app.screenshot(out(`onboarding-4-sample-${colorScheme}`));
    await turn(app, 'comment', 30000);
    // the person's turn: the sample answer is gone, and nothing is running in the conversation
    expect(app.texts().some(sample)).toBe(false);
    expect(app.texts().some((t) => t.startsWith('正在回答'))).toBe(false);
    await app.press('id:guide-next');

    // 5: which AI, and where to say what to change; the person's own message would end it (no answer is waited for)
    await app.waitFor(`id:guide-step-chat >> text:${TITLES.chat}`, { timeout: 10000 });
    await app.waitFor('id:engine-pick', { timeout: 20000 });
    await app.screenshot(out(`onboarding-5-demo-${colorScheme}`));
    // its turn, or the note that no agent is ready, passes on
    await app.waitUntil(() => app.shows('id:guide-replay') || app.shows('id:guide-next'), { timeout: 30000 });
    await app.press('id:guide-next');
    await app.waitFor('id:guide-finish', { timeout: 10000 });
    await app.screenshot(out(`onboarding-finished-${colorScheme}`));
    await app.press('id:guide-finish');
    expect(app.shows('id:guide')).toBe(false);
  }, 900000);
