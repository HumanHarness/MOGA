// Runs the beginner's tour (onboarding/tour.ts) in the real app, step by step, for the tutorial video: every step acts
// through the platform's input and waits for what the app really did. Needs the demo project (scripts/studio-seed.ts)
// in a server that started on another, empty project, so that opening Tobs is a real switch. Light and dark each change
// the project, so each wants a fresh seed: nsh test --target macos -v --filter "light" test/tour.test.tsx
// A `tour {json}` line is logged for the window, and before and after each step: what a video of the window is cut by.
import { expect, open, test } from 'nsh/test';
import { beginnerTour, type TourStep } from '../onboarding/tour';

const out = (name: string) => `../out/studio-tour/${name}.png`;
/** The file the drop step brings in: any picture put there first (a test cannot read where it runs). */
const DROPPED = `file://${encodeURI('/tmp/moga-tour/海报.png')}`;
type App = Awaited<ReturnType<typeof open>>;
const log = (o: object) => console.log(`tour ${JSON.stringify(o)}`);

async function act(app: App, s: TourStep, at: string) {
  if (s.action === 'press') {
    // the stage listens to the mouse itself: a press there is the button down and up where it is
    if (at === 'id:inspector') await app.drag(at, { x: 0 });
    else await app.press(at);
  } else if (s.action === 'type') {
    const before = app.value(at) ?? '';
    for (const c of s.text ?? '') {
      log({ event: 'key', id: s.id, key: c, at: Date.now() });
      await app.type(at, c);
    }
    expect(app.value(at)).toBe(before + s.text);
  } else if (s.action === 'drop') await app.dropFiles(at, [DROPPED]);
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`beginner tour (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.launcher': 'off', 'moga.settings': JSON.stringify({ lang: null, ui: 'zh-CN', engine: 'claude' }) },
    });
    await app.waitFor('id:rail-projects', { timeout: 20000 });
    // the tallest even content a 13-inch Mac's screen has room for under the window's title bar
    await app.setViewport(1440, 880);
    await app.waitUntil(() => app.requests().some((r) => r.url.endsWith('/list_engines')));
    // a recorder outside the app waits for the window at its size
    await app.wait(3000);
    log({
      event: 'window',
      ...app.window('main').state()?.contentBounds,
      frame: app.window('main').state()?.bounds,
      scale: app.window('main').state()?.scaleFactor,
    });
    // before the tour: whether Claude Code can answer, as the model picker shows it (greyed out when not)
    await app.press('id:engine-pick');
    await app.waitFor('text:Codex');
    const agent = app.enabled('text:Claude Code >> nth=0') && app.enabled('text:Claude Code >> nth=1');
    await app.keyboard.press('escape');
    await app.waitFor('text:Codex', { state: 'gone' });
    await app.wait(1500);
    let before = '';
    for (const s of beginnerTour.steps) {
      if (s.needs === 'agent' && !agent) {
        log({ event: 'skip', id: s.id, why: 'Claude Code is not ready' });
        continue;
      }
      const at = s.recorder?.at ?? s.target;
      await app.waitFor(at, { timeout: 10000 });
      const box = app.layout(at);
      // the pointer is there already from the step before (playing, then pausing: a wait while the film plays takes 2 s)
      if (at !== before) {
        if (s.action !== 'none' && s.action !== 'drop') await app.hover(at);
        await app.wait(700);
      }
      before = at;
      if (s.recorder?.key) {
        log({ event: 'key', id: s.id, key: s.recorder.key, combo: s.recorder.key, at: Date.now() });
        await app.keyboard.press(s.recorder.key);
        await app.wait(1200);
      }
      const { id, title, body, after, target, action } = s;
      log({ event: 'at', id, title, body, after, target, action, box, at: Date.now() });
      await act(app, s, at);
      if (s.waitFor) await app.waitFor(s.waitFor, { timeout: 30000 });
      if (s.recorder?.shows) await app.waitFor(s.recorder.shows, { timeout: 30000 });
      if (s.recorder?.gone) await app.waitFor(s.recorder.gone, { timeout: s.needs === 'agent' ? 900000 : 30000, state: 'gone' });
      log({ event: 'done', id: s.id, doneAt: Date.now() });
      if (s.hold !== 0) await app.wait(s.hold ?? 1000);
    }
    log({ event: 'end', at: Date.now(), texts: app.texts().length });
    await app.screenshot(out(`end-${colorScheme}`));
  }, 1200000);
