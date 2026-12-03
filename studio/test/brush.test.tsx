// Comment mode on the timeline: press and drag to brush a stretch while the preview follows. Inside one element's clip
// it selects part of that element (its own seconds and the film's); across tracks it selects a range over those layers.
// nsh test --target web test/brush.test.tsx (against the demo project: node scripts/studio-seed.ts)
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`brush the timeline (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:part-action-ask', { timeout: 15000 });
    // part of one element: the drag stays inside ask's clip, which starts at 5.33 s on the film
    await app.drag('id:part-action-ask', { x: 60 });
    // what is picked is said on the toolbar; the 反馈与历史 panel stays shut
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await app.wait(600);
    await app.screenshot(out(`brush-part-${colorScheme}`));
    await app.press('label:取消选中 >> nth=0');
    // across tracks: from kicker down over the rows below it
    await app.drag('id:part-intro-kicker', { x: 120, y: 110 });
    await app.wait(600);
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.press('id:card-bad');
    await app.wait(400);
    await app.screenshot(out(`brush-tracks-${colorScheme}`));
    await app.press('label:取消选中 >> nth=0');
  }, 60000);
