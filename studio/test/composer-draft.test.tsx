// The words being typed stay with the conversation: a panel switched to and from brings the composer back with them, and
// ↑ with nothing typed brings back what was sent before (↓ goes back toward what was there), as Tobs' composer does.
// nsh test --target web test/composer-draft.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts, on 8790).
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
type App = Awaited<ReturnType<typeof open>>;
/** Waits for the composer's words to pass `ok`, else fails saying which step and what they were. */
async function words(app: App, step: string, ok: (v: string) => boolean) {
  try {
    await app.waitUntil(() => ok(app.value('id:composer') ?? ''), { timeout: 5000 });
  } catch {
    throw new Error(`${step}: the composer holds ${JSON.stringify(app.value('id:composer'))}`);
  }
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`the words typed survive a panel switch, and ↑ brings back what was sent (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        // the chat-only layout with the library as a tab beside the chat: picking it takes the chat's place
        'moga.layout.v2': JSON.stringify({
          layout: {
            t: 'split',
            id: 'root',
            axis: 'row',
            kids: [
              { t: 'stack', id: 'a', tabs: ['chat', 'library'] },
              { t: 'stack', id: 'b', tabs: ['history'] },
            ],
          },
        }),
      },
    });
    await app.waitFor('id:composer', { timeout: 20000 });
    // the demo's conversation, which has messages to bring back (another test may have left a new one open)
    await app.press('id:sessions');
    await app.press('id:session-list >> text:这里按钮按下的时候形状来回变形，看着很晃');
    await app.waitFor('id:composer', { timeout: 5000 });
    const said = '把结尾的 logo 再放大一点';
    await app.type('id:composer', said);
    await app.wait(500);
    // the library in the chat's place, then the chat again
    await app.press('id:rail-library');
    await app.wait(1000);
    await app.press('id:rail-chat');
    await app.waitFor('id:composer', { timeout: 5000 });
    await words(app, 'back from the library', (v) => v.includes(said));
    await app.screenshot(out(`composer-draft-kept-${colorScheme}`));
    // cleared, ↑ brings back the last message sent, ↓ the empty draft again
    await app.clear('id:composer');
    await words(app, 'cleared', (v) => !v.trim());
    await app.keyboard.press('up');
    await words(app, '↑', (v) => !!v.trim());
    await app.screenshot(out(`composer-draft-recall-${colorScheme}`));
    await app.keyboard.press('down');
    await words(app, '↓', (v) => !v.trim());
  }, 90000);
