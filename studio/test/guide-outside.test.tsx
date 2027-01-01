// The onboarding for a person whose agent is outside MOGA (DeepSeek Harness, Claude Code over MCP), who opened its film
// from a link and never saw the Home: 反馈 offers the tour, and its first tasks go once round what MOGA is for, on this
// film. The agent is named, something in the picture is picked, a comment on it kept, then handed over by the person;
// nothing asks for the built-in agent, which they may never have set up.
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';
import { openWords } from './words';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of THEMES)
  test(`onboarding: an outside agent's person comments and hands it over (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      storage: { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.chat-agent-choice': 'mcp' },
      width: 1440,
      height: 900,
      colorScheme,
    });
    const says = (words: string) => app.waitUntil(() => app.texts().some((t) => t.startsWith(words)), { timeout: 30000 });
    await app.staged({ timeout: 30000 });
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-screen');
    await app.press('id:settings-nav-general');
    await app.press('id:settings-guide');
    // in this film: another would be one their agent does not work on
    expect(app.shows('id:guide-start-here')).toBe(false);
    await app.press('id:guide-start');

    await says('你用的是 MOGA 外面的 Agent');
    expect(app.shows('id:chat-pane')).toBe(false);
    await app.screenshot(out(`guide-outside-${colorScheme}`));

    await app.waitFor('id:guide-step-pick >> text:在预览上点选', { timeout: 30000 });
    await app.waitFor('id:guide-replay', { timeout: 60000 });
    await app.press('id:guide-next');

    // the person's own comment is only kept (what the demo's lands on takes a drawn picture: guide.test.tsx)
    await says('你来：点中画面里的一样东西');
    await app.keyboard.press('c');
    await openWords(app, 5000);
    await app.type('id:toolbar-draft', '标题再大一点');
    await app.press('id:toolbar-send');

    // the person hands it over: the task ends with it, and the next says what comes of it
    await says('你来：点「交给 Agent」，再点「外部 Agent」');
    await app.press('id:hand-feedback');
    await app.waitFor('id:batch-send-all');
    await app.screenshot(out(`guide-hand-${colorScheme}`));
    await app.press('id:batch-send-all');
    // no agent waits here: the line to tell it stays up until the next task, then is put away
    await says('你来：你的 Agent 要是还没在等');
    expect(app.shows('id:batch-nudge')).toBe(true);
    await app.screenshot(out(`guide-change-${colorScheme}`));
    await app.press('id:guide-next');
    await app.waitFor('id:guide-step-time >> text:移动时间', { timeout: 30000 });
    await app.waitUntil(() => !app.shows('id:batch-nudge'), { timeout: 10000 });
    await app.press('id:guide-skip');
  }, 200000);
