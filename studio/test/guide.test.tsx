// The onboarding: from the start screen's sample project, first who makes the changes and once round what MOGA is for
// (something picked, a comment on it, handed to the agent, what comes of it), then time, tabs and the rail's panels. In
// each a pointer does the task on the real Studio (a click on the frame really picks, the comment is really saved, the
// play bar really moves, a tab really opens), then it is the person's turn and the guide waits until they did it too.
// Against `moga serve` on its default port with the demo project (scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

import { THEMES } from './pictures';
import { openWords } from './words';
// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
type App = Awaited<ReturnType<typeof open>>;
const TITLES: Record<string, string> = {
  agent: '先选谁来改',
  pick: '在预览上点选',
  comment: '写一条批注',
  hand: '交给 Agent',
  chat: '看它改好',
  time: '移动时间',
  tabs: '预览里的标签页',
  panels: '认识左边的面板',
};

/** Waits for the person's turn in the task `id` (or that task to be done or passed over). */
async function turn(app: App, id: string, timeout = 30000) {
  await app.waitFor(`id:guide-step-${id} >> text:${TITLES[id]}`, { timeout });
  await app.waitFor('id:guide-replay', { timeout });
}

for (const colorScheme of THEMES)
  test(`onboarding: watch each task, then do one yourself (${colorScheme})`, async () => {
    // a first launch: the start screen, where the sample project is the way in
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      storage: {
        'moga.server': process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790',
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.setup': 'done',
      },
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
    });
    await app.waitFor('id:launcher', { timeout: 20000 });
    await app.wait(2500); // the launch's zoom
    await app.screenshot(out(`onboarding-launcher-${colorScheme}`));
    // the tasks run in a copy of the sample project, opened in this window
    await app.waitFor('id:first-time-start', { timeout: 20000 });
    await app.press('id:first-time-start');
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.waitFor('id:guide-intro', { timeout: 30000 });
    expect(app.shows('id:launcher')).toBe(false);
    await app.screenshot(out(`onboarding-intro-${colorScheme}`));
    await app.press('id:guide-start');

    // 1: who makes the changes; with no AI service connected yet, where one is
    await app.waitFor(`id:guide-step-agent >> text:${TITLES.agent}`, { timeout: 10000 });
    await app.waitFor('id:guide-spot', { timeout: 20000 });
    await app.screenshot(out(`onboarding-1-agent-${colorScheme}`));
    await app.waitUntil(() => app.shows('id:guide-replay') || app.shows(`id:guide-step-pick >> text:${TITLES.pick}`), { timeout: 30000 });
    if (app.shows(`id:guide-step-agent >> text:${TITLES.agent}`)) {
      await app.screenshot(out(`onboarding-1-key-${colorScheme}`));
      await app.press('id:guide-next');
    }

    // 2: a click on the frame picks, a box picks what it covers: the selection toolbar says what, over which stretch
    await app.waitFor(`id:guide-step-pick >> text:${TITLES.pick}`, { timeout: 20000 });
    await openWords(app, 20000);
    await app.waitFor('id:selection-toolbar', { timeout: 20000 });
    await app.screenshot(out(`onboarding-2-demo-${colorScheme}`));
    await turn(app, 'pick');
    await app.screenshot(out(`onboarding-2-yours-${colorScheme}`));
    // the person's own box ends the task
    await app.drag('id:inspector', { x: 80, y: 60 });

    // 3: one element picked, a verdict and a sentence, kept
    await app.waitFor(`id:guide-step-comment >> text:${TITLES.comment}`, { timeout: 10000 });
    await app.waitUntil(() => (app.value('id:toolbar-draft') ?? '').length > 2, { timeout: 30000 });
    await app.screenshot(out(`onboarding-3-demo-${colorScheme}`));
    await turn(app, 'comment');
    // the demo's comment is gone again: an agent gets only what the person wrote
    expect(app.texts().some((t) => t.startsWith('交给 Agent ·'))).toBe(false);
    await app.screenshot(out(`onboarding-3-yours-${colorScheme}`));
    await app.keyboard.press('c');
    await openWords(app, 5000);
    await app.type('id:toolbar-draft', '标题再大一点');
    await app.press('id:toolbar-send');
    await app.waitUntil(() => app.texts().includes('交给 Agent · 1'), { timeout: 5000 });

    // 4: nothing has gone to an agent until the person hands it over
    await turn(app, 'hand');
    await app.press('id:hand-feedback');
    await app.waitFor('id:batch-to-chat');
    await app.wait(400);
    await app.screenshot(out(`onboarding-4-hand-${colorScheme}`));
    await app.press('id:batch-to-chat');

    // 5: what comes of it; with nothing set up a sample answer shows it, and is gone again afterwards
    await app.waitFor(`id:guide-step-chat >> text:${TITLES.chat}`, { timeout: 10000 });
    const sample = (t: string) => t.startsWith('（这是引导里的示例回答');
    await app.waitUntil(() => app.texts().some(sample), { timeout: 30000 });
    await app.wait(800);
    await app.screenshot(out(`onboarding-5-sample-${colorScheme}`));

    // 6: the play bar, then a sideways drag around the frame, moves time
    await turn(app, 'time', 60000);
    expect(app.texts().some(sample)).toBe(false);
    await app.screenshot(out(`onboarding-6-time-${colorScheme}`));
    await app.press('id:guide-next');

    // 7: a composition or asset opens in a tab of its own from the tabs' +
    await turn(app, 'tabs');
    await app.screenshot(out(`onboarding-7-tabs-${colorScheme}`));
    await app.press('id:guide-next');

    // 8: the rail's panels: a switch dragged out puts the library right of the preview; it goes away again after
    await app.waitFor(`id:guide-step-panels >> text:${TITLES.panels}`, { timeout: 10000 });
    await app.waitFor('id:panel-library', { timeout: 20000 });
    await app.waitUntil(() => app.layout('id:panel-library')!.x > app.layout('id:stage-frame')!.x, { timeout: 5000 });
    await app.screenshot(out(`onboarding-8-panels-${colorScheme}`));
    await app.waitFor('id:guide-finish', { timeout: 30000 });
    await app.waitUntil(() => !app.shows('id:panel-library'), { timeout: 5000 });
    await app.screenshot(out(`onboarding-finished-${colorScheme}`));
    await app.press('id:guide-finish');
    expect(app.shows('id:guide')).toBe(false);
  }, 900000);
