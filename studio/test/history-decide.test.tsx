// What waits in 历史 is decided a step at a time or all at once: a step's ✓✓ (全部同意) keeps its elements, the header's
// keeps everything still waiting. Changes the project: run against a freshly seeded demo (node scripts/studio-seed.ts).
// nsh test --target web test/history-decide.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
// each waiting step of the demo has one element waiting: its pair names that one
const ACCEPT = 'label:全部同意（1 处）';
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
  await app.waitUntil(() => app.count(ACCEPT) > 0, { timeout: 10000 });
  await app.wait(600);
  await app.screenshot(out('history-decide-before'));
  const steps = app.count(ACCEPT);
  await app.press(`${ACCEPT} >> nth=0`);
  // that step is decided: its buttons go, the others stay
  await app.waitUntil(() => app.count(ACCEPT) < steps, { timeout: 15000 });
  await app.press('id:keep-all');
  await app.waitUntil(() => !app.shows('id:review-chip'), { timeout: 15000 });
  expect(app.count(ACCEPT)).toBe(0);
  await app.wait(600);
  await app.screenshot(out('history-decide-after'));
}, 90000);
