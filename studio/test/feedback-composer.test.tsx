// The 批注 view's own composer in the Agent panel (feedback-composer.tsx, docs/decisions/studio.md#agent-panel): its send
// key keeps a note and hands nothing over; the notes kept fold at the foot, open into rows as the list above draws its
// notes, and one is reworded by a press, sent alone or deleted; 交给 Agent hands the rest with what is still typed.
// nsh test --target web test/feedback-composer.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { quiet } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const RUN = Date.now().toString(36);

for (const colorScheme of ['light', 'dark'] as const)
  test(`the 批注 composer keeps, rewords, sends one and hands the rest (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.onboarded': '1',
        'moga.setup': 'done',
        'moga.seen-version': '9.9.9',
        'moga.chat-agent-choice': 'mcp',
        'moga.mcp-switch-asked': '1',
      },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await quiet(app);
    await app.press('id:rail-chat');
    await app.waitFor('id:feedback-draft', { timeout: 5000 });
    // a batch an earlier run left is handed over first
    if (app.shows('id:feedback-kept-toggle')) {
      await app.press('id:feedback-hand');
      await app.waitUntil(() => !app.shows('id:feedback-kept-toggle'), { timeout: 5000 });
    }
    const words = (i: number) => `第 ${i} 条 ${colorScheme} ${RUN}`;
    for (const i of [1, 2, 3]) {
      await app.type('id:feedback-draft', words(i));
      await app.press('id:feedback-keep');
      await app.waitUntil(() => app.value('id:feedback-draft') === '', { timeout: 5000 });
    }
    // kept, folded at the foot, and not in the list above
    await app.waitUntil(() => app.texts().includes('还没交给 Agent · 3'), { timeout: 5000 });
    expect(app.texts().some((x) => x.includes(words(1)))).toBe(false);
    await app.wait(300);
    await app.screenshot(out(`feedback-composer-folded-${colorScheme}`));

    // open: a press puts the words back to reword it
    await app.press('id:feedback-kept-toggle');
    await app.waitUntil(() => app.texts().some((x) => x.includes(words(1))), { timeout: 3000 });
    await app.press(`id:feedback-kept >> label:${words(1)}`);
    await app.waitFor('id:feedback-editing', { timeout: 3000 });
    expect(app.value('id:feedback-draft')).toBe(words(1));
    await app.wait(300);
    await app.screenshot(out(`feedback-composer-editing-${colorScheme}`));
    await app.clear('id:feedback-draft');
    await app.type('id:feedback-draft', `${words(1)} 改过`);
    await app.press('id:feedback-keep');
    // saved: the composer is empty again, and the row reads the new words
    await app.waitUntil(() => !app.shows('id:feedback-editing') && app.value('id:feedback-draft') === '', { timeout: 5000 });
    await app.waitFor(`id:feedback-kept >> label:${words(1)} 改过`, { timeout: 5000 });
    expect(app.texts().includes('还没交给 Agent · 3')).toBe(true);

    // the second sent alone, the third deleted
    await app.press('id:feedback-kept >> label:只把这一条交给外部 Agent >> nth=1');
    await app.waitUntil(() => app.texts().includes('还没交给 Agent · 2'), { timeout: 5000 });
    await app.press('id:feedback-kept >> label:删除这条批注 >> nth=1');
    await app.waitUntil(() => app.texts().includes('还没交给 Agent · 1'), { timeout: 5000 });

    // what is typed goes with the batch
    await app.type('id:feedback-draft', words(4));
    expect(app.texts().includes('交给外部 Agent · 2')).toBe(true);
    await app.press('id:feedback-hand');
    await app.waitUntil(() => !app.shows('id:feedback-kept-toggle'), { timeout: 5000 });
    await app.waitUntil(() => app.texts().some((x) => x.includes(words(4))), { timeout: 5000 });
    expect(app.texts().some((x) => x.includes(words(3)))).toBe(false);
  }, 90000);
