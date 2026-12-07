// A cloud project not on this computer, opened from the Home: its card's bar follows the download of the whole
// project (its bytes against its size, the import module's words under it), light and dark. Against `moga serve`
// signed in to a Hub (`node scripts/hub-local.ts --sign-in-as Vain`, behind a slow front so the bar can be seen) that
// keeps two cloud projects saved from another MOGA home, Tobs and Tobs Dark, with no folder of them here.
// nsh test --target web test/cloud-open-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
/** One cloud project per run, as it is on this computer once opened. */
const CARD = { light: 'label:从云端打开 Tobs', dark: 'label:从云端打开 Tobs Dark' };
type App = Awaited<ReturnType<typeof open>>;
async function until(app: App, part: string, timeout: number) {
  for (const end = Date.now() + timeout; Date.now() < end; await app.wait(100)) if (app.texts().some((t) => t.includes(part))) return;
  throw new Error(`no text with "${part}" in ${timeout} ms: ${JSON.stringify(app.texts())}`);
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`cloud project opening ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.onboarded': '1',
        'moga.setup': 'done',
        'moga.seen-version': '9.9.9',
      },
    });
    const card = CARD[colorScheme];
    await app.waitFor('id:launcher', { timeout: 20000 });
    await app.waitFor(card, { timeout: 20000 });
    await app.wait(1500);
    await app.press(card);
    await until(app, '正在下载', 15000);
    await app.wait(2500);
    await app.screenshot(out(`cloud-opening-${colorScheme}`));
    expect(app.texts().some((t) => /\d+ MB \/ \d+ MB · \d+%/.test(t))).toBe(true);
    // in, it goes into the project
    await app.waitFor('id:stage', { timeout: 120000 });
  }, 180000);
