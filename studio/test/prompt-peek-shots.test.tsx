// Resting on a quote of a sent message (or a mention, or the composer's 正在看 chip) opens what the agent reads for it: the words
// prompt_preview gives, the same chat_send puts in the prompt (features/prompt-peek.tsx). Light and dark.
// Against `moga serve` on its default port with the seeded project (node scripts/studio-seed.ts):
//   nsh test --target web test/prompt-peek-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a chip shows what the agent reads for it (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    // the seeded conversation, the last one, opens with the Studio (the preview is not needed here)
    await app.waitFor('id:quote-moment', { timeout: 30000 });

    // a sent message's moment: what it brought the agent
    await app.hover('id:quote-moment');
    await app.waitFor('id:prompt-peek', { timeout: 5000 });
    await app.waitUntil(() => app.texts().some((t) => t.includes('<moment composition="teaser"')), { timeout: 5000 });
    expect(app.shows('text:Agent 收到的内容')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`prompt-peek-quote-${colorScheme}`));
  }, 90000);
