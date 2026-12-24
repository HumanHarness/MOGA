// Several captions picked (features/tsx-layers-header.tsx, #2438), on the web target: the tab column shows every value
// they share, not only the transform: a size, a colour, each 混合 where the lines differ, and a number typed sets each
// line to it in one set_tsx_attrs. Pictures land in out/studio-nsh/layers-mixed-*.png. Against `moga serve --project
// <node scripts/studio-seed.ts --tracks --subtitles>` on its default port: nsh test --target web test/layers-mixed.test.tsx
import { expect, open, test, type App } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

async function shot(app: App, name: string) {
  if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
  await app.wait(300);
  await app.screenshot(out(name));
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`several captions picked: every value they share, mixed where they differ (${colorScheme})`, async () => {
    const app = await open('./layers-mixed-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: {
        'moga.server': SERVER,
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.tabs': JSON.stringify({ width: 320 }),
      },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('f6');
    await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
    // the second line in another look: its size and colour differ from the other two
    const writes = () => app.requests().filter((r) => r.url.includes('/api/ops/set_tsx_attrs'));
    await app.keyboard.press('f8');
    await app.waitUntil(() => writes().length === 1);
    await app.waitFor('id:tsx-phase-ready');
    await app.keyboard.press('f7');
    await app.waitFor('id:tsx-layers');
    expect(app.texts()).toContain('3 个图层');
    for (const attr of ['x', 'y', 'size', 'color']) expect(app.layout(`id:tsx-layers-${attr}`) !== null).toBe(true);
    // what names a line and when it plays, and its words, are each line's own
    for (const attr of ['start', 'duration', 'text']) expect(app.layout(`id:tsx-layers-${attr}`)).toBe(null);
    expect(app.texts().filter((t) => t === '混合').length).toBe(2);
    await shot(app, `layers-mixed-picked-${colorScheme}`);

    // a size typed: each line set to it in one set_tsx_attrs, leaving out those already there, and no longer 混合
    await app.press('id:tsx-layers-size-field');
    await app.waitFor('id:tsx-layers-size-field-input', { timeout: 3000 });
    for (let i = 0; i < 4; i++) await app.keyboard.press('backspace');
    await app.type('id:tsx-layers-size-field-input', '64');
    await app.submit('id:tsx-layers-size-field-input');
    await app.waitUntil(() => writes().length === 2);
    const sets = (JSON.parse(writes().at(-1)!.body!) as { tsxEdit: { sets: { element: string; attr: string; value: string }[] } }).tsxEdit.sets;
    expect(sets).toEqual([{ element: 'line2', attr: 'size', value: '{64}' }]);
    await app.waitFor('id:tsx-phase-ready');
    await app.waitUntil(() => app.texts().filter((t) => t === '混合').length === 1);
    await shot(app, `layers-mixed-set-${colorScheme}`);

    // the second line's look put back, for other runs on the same project
    await app.keyboard.press('f9');
    await app.waitUntil(() => writes().length === 3);
    await app.waitFor('id:tsx-phase-ready');
  });
