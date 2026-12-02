// Agreeing or disagreeing with a model's finding, which says a moment is good or bad: agreeing keeps it as an
// example with that verdict, disagreeing closes it and the judge is told next time. nsh test --target web test/finding.test.tsx, against a freshly seeded demo
// (node scripts/studio-seed.ts): the light run answers the two seeded findings, the dark run looks at the answers.
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
const real = '三张卡片依次出场，节奏清楚';
const wrong = '结尾 logo 太小，看不清';

test('answer a model finding (light)', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor(`label:AI 评审：${real}`, { timeout: 15000 });
  await app.press(`label:AI 评审：${real}`);
  await app.waitFor('id:finding-agree', { timeout: 5000 });
  await app.screenshot(out('finding-light'));
  await app.press('id:finding-agree');
  await app.type('id:finding-why', '先后有间隔，看得出顺序');
  await app.press('id:finding-submit');
  await app.waitFor('id:finding-answer', { timeout: 10000 });
  await app.wait(400);
  await app.screenshot(out('finding-accepted-light'));
  await app.press(`label:AI 评审：${wrong}`);
  await app.press('id:finding-disagree');
  await app.press('id:finding-submit');
  await app.waitFor('text:不同意：下次评审不会再这样说', { timeout: 10000 });
}, 60000);

test('answered findings say what was decided (dark)', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: 'dark',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor(`label:AI 评审：${real}`, { timeout: 15000 });
  await app.press(`label:AI 评审：${real}`);
  await app.waitFor('id:finding-answer', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out('finding-accepted-dark'));
}, 60000);
