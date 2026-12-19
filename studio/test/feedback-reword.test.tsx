// 反馈's foot (docs/decisions/feedback.md#feedback-panel): a note still kept in the batch is reworded in place, its
// words back in the field that wrote it (edit_held_note), and a note handed leaves the field empty again. Then, the
// first time an agent outside MOGA waits while the person works with the built-in agent, the panel asks once whether
// to show 批注 alone. nsh test --target web test/feedback-reword.test.tsx, against a freshly seeded demo
// (node scripts/studio-seed.ts) on which an agent outside MOGA waits in wait_feedback (node scripts/feedback-waiter.ts
// <project>, while it runs).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const RUN = Date.now().toString(36);

for (const colorScheme of ['light', 'dark'] as const)
  test(`a kept note is reworded from 反馈's batch, and an outside agent waiting is offered once (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.chat-agent-choice': 'builtin' },
    });
    // the panel alone matters here: no wait for the preview's stage
    await app.waitFor('id:rail-chat', { timeout: 30000 });
    await app.press('id:rail-chat');
    await app.waitFor('id:chat-pane', { timeout: 10000 });
    // an outside agent waits on this project: asked once, at the top of the panel, wherever it shows
    await app.waitFor('id:hub-switch-offer', { timeout: 10000 });
    await app.wait(300);
    await app.screenshot(out(`feedback-offer-${colorScheme}`));
    await app.press('id:hub-switch-no');
    await app.waitUntil(() => !app.shows('id:hub-switch-offer'), { timeout: 3000 });
    expect(app.shows('id:chat-pane')).toBe(true);

    await app.press('id:hub-feedback');
    await app.waitFor('id:feedback-say', { timeout: 5000 });
    // a batch an earlier run left is handed over first
    if (app.texts().some((x) => x.startsWith('交给 Agent · '))) {
      await app.press('id:feedback-batch');
      await app.press('id:batch-send-all');
      await app.waitUntil(() => !app.texts().some((x) => x.startsWith('交给 Agent · ')), { timeout: 5000 });
    }
    const words = (i: number) => `第 ${i} 条 ${colorScheme} ${RUN}`;
    for (const i of [1, 2]) {
      await app.type('id:feedback-say-input', words(i));
      await app.press('id:feedback-say-send');
      await app.waitUntil(() => app.value('id:feedback-say-input') === '', { timeout: 5000 });
    }
    await app.press('id:feedback-batch');
    await app.waitFor('id:feedback-batch-list', { timeout: 3000 });
    await app.waitFor(`id:feedback-batch-list >> text:${words(1)}`, { timeout: 5000 });
    await app.wait(300);
    await app.screenshot(out(`feedback-kept-${colorScheme}`));

    // its pencil puts the words back in the field, which says what they are now
    await app.press(`id:feedback-batch-list >> label:改写这条批注 >> nth=0`);
    await app.waitFor('id:feedback-say-editing', { timeout: 3000 });
    const first = app.value('id:feedback-say-input');
    expect([words(1), words(2)]).toContain(first);
    await app.wait(300);
    await app.screenshot(out(`feedback-rewording-${colorScheme}`));
    await app.clear('id:feedback-say-input');
    await app.type('id:feedback-say-input', `${first} 改过`);
    await app.press('id:feedback-say-send');
    // saved in place: the field is empty and a new note again, the row reads the new words, the batch still holds two
    await app.waitUntil(() => !app.shows('id:feedback-say-editing') && app.value('id:feedback-say-input') === '', { timeout: 5000 });
    await app.waitFor(`id:feedback-batch-list >> text:${first} 改过`, { timeout: 5000 });
    expect(app.texts().includes('交给 Agent · 2')).toBe(true);

    // handed while being reworded: the field lets go of it
    await app.press(`id:feedback-batch-list >> label:改写这条批注 >> nth=0`);
    await app.waitFor('id:feedback-say-editing', { timeout: 3000 });
    await app.press('id:batch-send-all');
    await app.waitUntil(() => !app.shows('id:feedback-say-editing'), { timeout: 5000 });
    expect(app.value('id:feedback-say-input')).toBe('');
    // and the batch is handed, so the next run starts with none kept
    await app.waitUntil(() => !app.texts().some((x) => x.startsWith('交给 Agent · ')), { timeout: 5000 });
  }, 90000);
