// Quick track edits from the playhead (#1890, docs/decisions/timeline.md §7.6) on `cut`, the seed's track composition
// (shot-a 0–3 s and shot-b 3–6 s on track 1, title 0.5–2.5 s on track 2, nest 3.5–5.5 s on track 3): A picks every clip
// from the playhead on, Alt+Shift+→ nudges them ten frames, Ctrl/⌘+Shift+] ripple trims the picked clip's tail to the playhead
// and pulls what follows, and Insert gap (on G here) opens a second at the playhead. Each edit is one undo.
// Pictures land in out/studio-nsh/timeline-quick-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks): nsh test --target web test/timeline-quick.test.tsx
import { expect, open, test } from 'nsh/test';
// MOGA's own keys on track compositions, which these steps press (剪映's are the default)
const MOGA_KEYS = JSON.stringify({ tracks: 'moga' });

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
type App = Awaited<ReturnType<typeof open>>;
/** Moves the playhead to `s` seconds with the clock's field. */
async function at(app: App, s: string) {
  await app.clear('id:clock');
  await app.type('id:clock', s);
  await app.submit('id:clock');
  await app.wait(600);
}
/** The left edge of a clip on the timeline, in points. */
const left = (app: App, id: string) => app.layout(`id:timeline-clip-${id}`)?.x ?? Number.NaN;
/** Waits for a clip's left edge to settle somewhere other than `from`. */
const moved = (app: App, id: string, from: number) => app.waitUntil(() => Math.abs(left(app, id) - from) > 1, { timeout: 10000 });
const back = (app: App, id: string, from: number) => app.waitUntil(() => Math.abs(left(app, id) - from) < 1, { timeout: 10000 });

for (const colorScheme of ['light', 'dark'] as const)
  test(`pick forward, nudge, ripple trim and insert a gap on a track composition (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: {
        'moga.keys.presets': MOGA_KEYS,
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.keys': JSON.stringify({ 'tracks:insert-gap': 'g' }),
      },
    });
    // the timeline reads the project, not the preview's stage, so a machine without a GPU runs this too
    await app.waitFor('id:rail-timeline', { timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'cut');
    await app.waitFor('id:palette-row-composition:cut', { timeout: 5000 });
    await app.press('id:palette-row-composition:cut');
    await app.wait(1000);
    if (!app.shows('id:timeline-ruler')) await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-v1/shot-b', { timeout: 10000 });
    await app.wait(600);
    const shotA = left(app, 'v1/shot-a');
    const shotB = left(app, 'v1/shot-b');
    const title = left(app, 'v2/title');
    const nest = left(app, 'v3/nest');

    // A at 3.2 s picks shot-b and nest; ten frames later they start a third of a second on, shot-a and title stay
    await at(app, '3.2');
    await app.keyboard.press('a');
    await app.wait(400);
    await app.keyboard.press('alt+shift+right');
    await moved(app, 'v1/shot-b', shotB);
    await moved(app, 'v3/nest', nest);
    expect(Math.abs(left(app, 'v1/shot-a') - shotA) < 1).toBe(true);
    expect(Math.abs(left(app, 'v2/title') - title) < 1).toBe(true);
    await app.screenshot(out(`timeline-quick-nudge-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await back(app, 'v1/shot-b', shotB);
    await back(app, 'v3/nest', nest);

    // Ctrl/⌘+Shift+] at 2 s with shot-a picked: shot-a ends at 2 s, and shot-b and nest, on a track that syncs, follow
    await at(app, '1');
    await app.drag('id:timeline-clip-v1/shot-a', { x: 0, y: 0 });
    await app.wait(400);
    await at(app, '2');
    await app.keyboard.press('mod+shift+]');
    await moved(app, 'v1/shot-b', shotB);
    await moved(app, 'v3/nest', nest);
    expect(left(app, 'v1/shot-b') < shotB).toBe(true);
    await app.screenshot(out(`timeline-quick-ripple-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await back(app, 'v1/shot-b', shotB);
    await back(app, 'v3/nest', nest);

    // G at 3 s opens a second at the playhead: shot-b and nest move on, shot-a and title stay
    await at(app, '3');
    await app.keyboard.press('g');
    await moved(app, 'v1/shot-b', shotB);
    await moved(app, 'v3/nest', nest);
    expect(left(app, 'v1/shot-b') > shotB).toBe(true);
    expect(Math.abs(left(app, 'v1/shot-a') - shotA) < 1).toBe(true);
    expect(Math.abs(left(app, 'v2/title') - title) < 1).toBe(true);
    await app.screenshot(out(`timeline-quick-gap-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await back(app, 'v1/shot-b', shotB);
    await back(app, 'v3/nest', nest);
  }, 120000);
