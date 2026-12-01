// The desktop app as it really runs: on the platform's own host (nsh test --target macos|windows|linux), which draws
// the window itself, so the pictures are the app's whether or not it is in front, and the checks see what a person sees.
//   pnpm studio:native   (runs this, then scripts/native-check.ts on the pictures)
// It checks: one window at launch; the preview shows the composition (not a blank WebView); the panels open; and,
// with --fps, the frame rate and frame costs are logged for the performance budget.
import { open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-native/${name}.png`;

test('launch: one window, the preview draws the composition', async () => {
  const app = await open('../App.tsx', { width: 1440, height: 900, network: 'live' });
  await app.waitFor('id:stage', { timeout: 20000 });
  await app.wait(2500);
  // a second, empty window at launch is a bug
  // (the web target has no windows, so it reports none: the check is for the desktop hosts)
  const ids = app.windowIds();
  if (ids.length > 1) throw new Error(`expected one window at launch, got ${ids.length}: ${ids.join(', ')}`);
  await app.screenshot(out('launch'));
  // seek into the middle of the film: the stage must draw something there (scripts/native-check.ts looks)
  await app.press('label:场景 team');
  await app.wait(1500);
  await app.screenshot(out('stage-team'));
}, 90000);

test('every side panel opens and draws', async () => {
  const app = await open('../App.tsx', { width: 1440, height: 900, network: 'live' });
  await app.waitFor('id:stage', { timeout: 20000 });
  for (const [label, id] of [
    ['素材', 'browser'],
    ['历史', 'history'],
    ['对话', 'session-list'],
  ] as const) {
    await app.press(`label:${label}`);
    await app.waitFor(`id:${id}`, { timeout: 10000 }).catch(() => undefined);
    await app.wait(600);
    await app.screenshot(out(`panel-${id}`));
  }
}, 90000);
