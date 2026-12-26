// 反馈, one panel for 批注 and 对话 (docs/decisions/feedback.md#feedback-panel): its two sides as icons in the header,
// the conversation first for a person working with the built-in agent, 批注 alone for one working with an agent outside
// MOGA; the batch at 批注's foot. nsh test --target web test/feedback-hub.test.tsx, against a freshly seeded demo
// (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`反馈 switches between 批注 and 对话, and an outside agent has 批注 alone (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    // one switch on the rail; the built-in agent's person starts on the conversation
    expect(app.shows('id:rail-feedback')).toBe(false);
    await app.press('id:rail-chat');
    await app.waitFor('id:chat-pane', { timeout: 10000 });
    expect(app.shows('id:hub-feedback')).toBe(true);
    expect(app.accessibility('id:hub-chat')?.selected).toBe(true);
    const switchX = app.layout('id:hub-bar')!.x;
    // 批注: the list, and the batch at its foot
    await app.press('id:hub-feedback');
    await app.waitFor('id:feedback-panel', { timeout: 5000 });
    expect(app.shows('id:chat-pane')).toBe(false);
    expect(app.accessibility('id:hub-feedback')?.selected).toBe(true);
    expect(app.layout('id:hub-bar')!.x).toBe(switchX);
    await app.waitFor('id:feedback-batch', { timeout: 3000 });
    await app.press('id:feedback-batch');
    await app.waitFor('id:feedback-batch-list', { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`feedback-hub-builtin-${colorScheme}`));
    await app.press('id:feedback-batch');
    // a note written straight in the panel, with nothing picked: it waits in the batch
    const before = app.texts().find((x) => x.startsWith('交给 Agent · '));
    await app.type('id:feedback-say-input', `面板里直接写的批注 ${colorScheme}`);
    await app.press('id:feedback-say-send');
    await app.waitUntil(() => app.texts().find((x) => x.startsWith('交给 Agent · ')) !== before, { timeout: 5000 });
    await app.wait(300);
    await app.screenshot(out(`feedback-hub-say-${colorScheme}`));
    // / names a skill: the pick offers the library's skills alone, and it goes in as a chip (docs/decisions/feedback.md#note-skill)
    await app.type('id:feedback-say-input', '照这个思路 ');
    await app.press('id:feedback-say-slash');
    await app.waitFor('id:pick-head', { timeout: 3000 });
    expect(app.shows('id:palette-group-now')).toBe(false);
    await app.type('id:palette-input', 'component');
    await app.waitFor('id:palette-row-skill:component', { timeout: 5000 });
    await app.press('id:palette-row-skill:component');
    await app.press('id:pick-confirm');
    await app.waitUntil(() => app.shows('id:feedback-say-input >> text:component'), { timeout: 3000 });
    expect(app.shows('id:palette')).toBe(false);
    await app.wait(300);
    await app.screenshot(out(`feedback-hub-skill-${colorScheme}`));
    await app.press('id:feedback-say-send');
    await app.waitUntil(() => app.value('id:feedback-say-input') === '', { timeout: 5000 });
    // a row unfolds in place: its people, a field to answer and the way to its whole thread
    await app.press('text:标题出现太慢');
    await app.waitFor('id:feedback-unfolded', { timeout: 5000 });
    await app.waitFor('id:feedback-unfolded >> id:note-follow-input', { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`feedback-hub-unfolded-${colorScheme}`));
    // an opened note: its follow-up is the same field, at the panel's foot where the new note's was
    await app.press('id:feedback-open-thread');
    await app.waitFor('id:feedback-detail', { timeout: 5000 });
    await app.waitFor('id:note-follow-slash', { timeout: 3000 });
    expect(app.shows('id:feedback-say')).toBe(false);
    await app.type('id:note-follow-input', `再快一点 ${colorScheme}`);
    await app.wait(300);
    await app.screenshot(out(`feedback-hub-follow-${colorScheme}`));
    await app.press('id:note-follow-send');
    await app.waitUntil(() => app.value('id:note-follow-input') === '', { timeout: 5000 });
    await app.waitFor(`text:再快一点 ${colorScheme}`, { timeout: 5000 });
    await app.press('id:feedback-back');
    await app.waitFor('id:feedback-say', { timeout: 3000 });
    // and back to the conversation
    await app.press('id:hub-chat');
    await app.waitFor('id:chat-pane', { timeout: 3000 });
    expect(app.accessibility('id:hub-chat')?.selected).toBe(true);
    // an agent outside MOGA: no conversation side, 批注 only
    await app.press('id:hub-mode');
    await app.press('id:hub-mode-mcp');
    await app.waitFor('id:feedback-panel', { timeout: 3000 });
    expect(app.shows('id:hub-chat')).toBe(false);
    expect(app.shows('id:chat-pane')).toBe(false);
    await app.wait(300);
    await app.screenshot(out(`feedback-hub-mcp-${colorScheme}`));
    // back to the built-in agent, so the next run starts as the demo does
    await app.press('id:hub-mode');
    await app.press('id:hub-mode-builtin');
    await app.waitFor('id:hub-chat', { timeout: 3000 });
  }, 90000);
