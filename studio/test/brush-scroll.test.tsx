// A brush across tracks follows them as they scroll: rows the wheel brings under a held pointer join the selection, and
// a pointer dragged past the bottom of the tracks scrolls them.
// nsh test test/brush-scroll.test.tsx (the wheel under a held pointer: only headless, Linux and iOS can hold a drag), and
// with --target web or macos (the edge; the pictures). Against the demo project: node scripts/studio-seed.ts
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

type Opened = Awaited<ReturnType<typeof open>>;

// a short window, so the six tracks do not all fit (a macOS window may come up taller: they still scroll a little)
const open_ = async (colorScheme: 'light' | 'dark') => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 480,
    colorScheme,
    network: 'live',
    storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:part-action-cta', { timeout: 15000 });
  return app;
};

/** Said on the cards, a row further down: the card shows it once the brush takes that row's layer. */
const LOWER = '三张卡片依次出场，节奏清楚';
const takesLower = (app: Opened) => app.texts().includes(LOWER);
/** How far down the top track's block sits. */
const top = (app: Opened) => app.layout('id:part-action-cta')!.y;

/** A platform draws pictures; the headless runner has none to take. */
const shot = (app: Opened, name: string) =>
  app.screenshot(out(name)).catch((e) => {
    if (!/needs a real platform/.test(String(e))) throw e;
  });

for (const colorScheme of ['light', 'dark'] as const) {
  test(`brush across tracks while the wheel scrolls them (${colorScheme})`, async () => {
    const app = await open_(colorScheme);
    const before = top(app);
    // press on the first track and pull to the left and one row down
    try {
      await app.dragAndHold('id:part-action-cta', { x: -250, y: 50 });
    } catch (e) {
      // web and macOS cannot hold a drag in a test: nothing to check here on them
      if (!/runs headless/.test(String(e))) throw e;
      console.log('skipped: this target cannot hold a drag');
      return;
    }
    await app.wait(300);
    expect(app.texts().includes('一段')).toBe(true);
    expect(takesLower(app)).toBe(false);
    // the wheel scrolls the tracks while the pointer stays put: the rows that pass under it join
    await app.scroll('id:tracks', 60);
    await app.wait(300);
    expect(top(app)).toBe(before - 60);
    expect(takesLower(app)).toBe(true);
    await app.drop();
    await app.wait(200);
    expect(takesLower(app)).toBe(true);
    await app.press('label:取消选中 >> nth=0');
  }, 60000);

  test(`a brush past the bottom of the tracks scrolls them (${colorScheme})`, async () => {
    const app = await open_(colorScheme);
    const tracks = app.layout('id:tracks')!;
    const from = app.layout('id:part-action-cta')!;
    await app.drag('id:part-action-cta', { x: -250, y: tracks.y + tracks.height - 6 - (from.y + from.height / 2) });
    await app.wait(400);
    expect(top(app)).toBeLessThan(from.y);
    expect(takesLower(app)).toBe(true);
    // let go: the tracks stay where they are
    const after = top(app);
    await app.wait(400);
    expect(top(app)).toBe(after);
    await shot(app, `brush-edge-${colorScheme}`);
    await app.press('label:取消选中 >> nth=0');
  }, 60000);
}
