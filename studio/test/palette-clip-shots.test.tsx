// Pictures of what the palette calls the things inside a composition, light and dark: its filter is 图层/片段, and each
// hit says 图层 in a layer composition and 片段 on a track of a track composition (GLOSSARY.md Clip). nsh test --target web
// test/palette-clip-shots.test.tsx, against `moga serve --project <a copy of examples/tobs with a track composition whose text says Team>` on its default port; pictures in
// out/studio-nsh/palette-clip-*.png.
import { open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const storage = { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off' };
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the palette's filter for layers and clips (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme, network: 'live', storage });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('mod+k');
    await app.waitFor('id:palette-grid', { timeout: 5000 });
    await app.type('id:palette-input', 'Team');
    await app.waitUntil(() => app.texts().some((x) => x.includes('里的图层') || x.includes('里的元素')), { timeout: 8000 });
    await app.wait(500);
    await app.screenshot(out(`palette-clip-${colorScheme}`));
  });
