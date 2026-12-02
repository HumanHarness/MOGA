// Enter on the @ list takes the highlighted row, after the arrows too, where the editor itself lets Enter through and
// splits the line (the web's): the split is taken back and a chip stands where the @query was. nsh test --target web
// test/composer-enter.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const chips = 'id:composer >> id:draft-chip';

for (const [typed, arrows] of [
  ['@', 0],
  ['@', 2],
  ['@cta', 0],
  ['@cta', 1],
] as const)
  test(`${typed}, ${arrows} × ↓, then Enter takes the highlighted row`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:composer', { timeout: 20000 });
    await app.type('id:composer', typed);
    await app.waitFor('id:suggestions', { timeout: 5000 });
    for (let i = 0; i < arrows; i++) await app.keyboard.press('ArrowDown');
    await app.wait(200);
    await app.keyboard.press('Enter');
    await app.waitUntil(() => app.count(chips) === 1 && !app.shows('id:suggestions'), { timeout: 3000 });
    expect(app.texts()).not.toContain(typed);
  }, 60000);
