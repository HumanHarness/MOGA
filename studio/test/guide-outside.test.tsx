// The onboarding for a person whose agent is outside MOGA (DeepSeek Harness, Claude Code over MCP): the agent's task says
// where that agent is told what to change, and asks nothing of the built-in one, which they may never have signed in to.
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of THEMES)
  test(`onboarding: an outside agent's task (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      storage: { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.chat-agent-choice': 'mcp' },
      width: 1440,
      height: 900,
      colorScheme,
    });
    await app.staged({ timeout: 30000 });
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-screen');
    await app.press('id:settings-nav-general');
    await app.press('id:settings-guide');
    await app.press('id:guide-start-here');
    await app.waitFor('id:guide-stepper', { timeout: 10000 });
    await app.press('id:guide-step-chat');
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('你用的是 MOGA 外面的 Agent')), { timeout: 15000 });
    expect(app.shows('id:chat-pane')).toBe(false);
    await app.screenshot(out(`guide-outside-${colorScheme}`));
    // watched, then over: no message to a built-in agent is waited for
    await app.waitFor('id:guide-intro', { timeout: 30000 });
  }, 120000);
