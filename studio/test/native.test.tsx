// The desktop app as it really runs: on the platform's own host (nsh test --target macos|windows|linux), which draws
// the window itself, so the pictures are the app's whether or not it is in front, and the checks see what a person sees.
//   pnpm studio:native   (runs this, then scripts/native-check.ts on the pictures)
// It checks: one window at launch; the preview shows the composition (not a blank WebView); the panels open; and,
// with --fps, the frame rate and frame costs are logged for the performance budget.
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-native/${name}.png`;
type App = Awaited<ReturnType<typeof open>>;
/** A picture, and a log line saying where the stage sits in it, so scripts/native-check.ts looks at the stage alone. */
async function shot(app: App, name: string) {
  await app.screenshot(out(name));
  const b = app.layout('id:stage');
  if (b) console.log(`stage-box ${name}.png ${b.x} ${b.y} ${b.width} ${b.height}`);
}

test('launch: one window, the preview draws the composition', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage', { timeout: 20000 });
  // the stage page reports when it has loaded the composition: if it never does, the WebView or the server is at fault,
  // and if it does but the pictures show nothing, the screenshot misses the WebView
  await app.waitFor('id:stage-ready', { timeout: 20000 }).catch(() => {
    throw new Error('the stage never said it loaded the composition (the WebView page or the server failed, not the screenshot)');
  });
  await app.wait(1000);
  // a second, empty window at launch is a bug
  // (the web target has no windows, so it reports none: the check is for the desktop hosts)
  const ids = app.windowIds();
  if (ids.length > 1) throw new Error(`expected one window at launch, got ${ids.length}: ${ids.join(', ')}`);
  await shot(app, 'launch');
  // seek into the middle of the film: the stage must draw something there (scripts/native-check.ts looks)
  await app.press('label:场景 team');
  await app.wait(1500);
  await shot(app, 'stage-team');
}, 90000);

test('every side panel opens and draws', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage', { timeout: 20000 });
  for (const [label, id, then] of [
    ['素材', 'browser', ''],
    ['历史', 'history', ''],
    ['对话', 'session-list', 'id:sessions'],
  ] as const) {
    await app.press(`label:${label}`);
    if (then) await app.press(then);
    // a panel that does not show what it should fails here, rather than leaving a wrong picture behind
    await app.waitFor(`id:${id}`, { timeout: 10000 });
    await app.wait(600);
    await app.screenshot(out(`panel-${id}`));
  }
}, 90000);

// dragging the playhead, as a person scrubs: the frame rate and frame costs logged meanwhile (--fps) are what
// scripts/native-check.ts holds against this machine's baseline
test('dragging the playhead keeps the preview smooth', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage-ready', { timeout: 20000 });
  await app.wait(1200);
  console.log('perf drag begin');
  for (let i = 0; i < 3; i++) {
    await app.drag('label:时间', { x: 420 });
    await app.drag('label:时间', { x: -420 });
  }
  // the readout comes once a second: let the last second of the drag in
  await app.wait(1100);
  console.log('perf drag end');
}, 90000);
