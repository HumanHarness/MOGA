// Enter on the @ or / list takes the best match for all that is typed, however soon after the last letter it comes, and
// a row the arrows moved to. Where the editor itself lets Enter through and splits the line (the web's), the split is
// taken back and a chip stands where the @query was.
import { expect, test } from 'nsh/test';
import { open } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const chips = 'id:composer >> id:draft-chip';

for (const platform of ['macos', 'web'] as const)
  test(`Enter takes the row of the whole query (${platform})`, async () => {
    const app = await open('../App.tsx', { platform, locale: 'zh-CN', width: 1440, height: 900, storage: { 'moga.settings': ZH } });
    await app.waitFor('id:messages', { timeout: 20000 });
    await app.settled();
    /** What the composer shows once `typed` and the keys after it have taken a row; `pause`: once the list has settled. */
    const taken = async (typed: string, arrows: number, pause: boolean) => {
      // the list is open at its sign, as it is for a person typing on
      await app.type('id:composer', typed[0]!);
      await app.waitFor('id:suggestions', { timeout: 5000 });
      await app.type('id:composer', typed.slice(1));
      if (pause) await app.settled();
      for (let i = 0; i < arrows; i++) await app.keyboard.press('down');
      await app.keyboard.press('Enter');
      await app.waitUntil(() => !app.shows('id:suggestions'), { timeout: 3000 });
      // a reference is a chip in the text, a skill one over it
      const got = [app.value('id:composer'), app.count(chips), ...app.texts().filter((t) => t.startsWith('/'))];
      await app.clear('id:composer');
      return got;
    };
    // (the arrow moved the row: another one is taken)
    expect(await taken('@te', 1, true)).not.toEqual(await taken('@te', 0, true));
    for (const [typed, arrows] of [
      ['@cta', 0],
      ['@te', 1],
      ['/re', 0],
    ] as const)
      expect(await taken(typed, arrows, false)).toEqual(await taken(typed, arrows, true));
  }, 60000);
