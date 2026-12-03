// What waits in 历史 is decided a step at a time or all at once: a step's 全部同意 keeps its elements, the header's
// keeps everything still waiting. Changes the project: run against a freshly seeded demo (node scripts/studio-seed.ts).
// nsh test --target web test/history-decide.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

test('a step, then everything, is accepted in one press', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage', { timeout: 15000 });
  if (!app.shows('id:history')) await app.press('id:rail-history');
  await app.waitFor('id:review-chip', { timeout: 15000 });
  await app.waitUntil(() => app.count('text:全部同意') > 0, { timeout: 10000 });
  await app.wait(600);
  await app.screenshot(out('history-decide-before'));
  const steps = app.count('text:全部同意');
  await app.press('text:全部同意 >> nth=0');
  // that step is decided: its buttons go, the others stay
  await app.waitUntil(() => app.count('text:全部同意') < steps, { timeout: 15000 });
  await app.press('id:keep-all');
  await app.waitUntil(() => !app.shows('id:review-chip'), { timeout: 15000 });
  expect(app.count('text:全部同意')).toBe(0);
  await app.wait(600);
  await app.screenshot(out('history-decide-after'));
}, 90000);
