// The pictures the layout question shows (studio/presets/*.webp): each layout as it really looks, on the seeded demo,
// light and dark. Run again when the panels change, then shrink each to 480 × 300:
// convert ../out/studio-nsh/layout-<id>-<light|dark>.png -resize 480x300 -quality 82 presets/<id>-<light|dark>.webp
// nsh test --target web test/layout-shots.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts, on 8790).
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const stack = (id: string, ...tabs: string[]) => ({ t: 'stack', id, tabs });
const LAYOUTS = {
  chat: { t: 'split', id: 'root', axis: 'row', kids: [stack('a', 'chat'), stack('b', 'history')] },
  simple: { t: 'split', id: 'root', axis: 'row', kids: [stack('a', 'chat'), stack('b', 'preview')] },
  default: {
    t: 'split',
    id: 'root',
    axis: 'row',
    kids: [stack('a', 'chat'), { t: 'split', id: 'main', axis: 'col', kids: [stack('b', 'preview'), stack('c', 'timeline')] }],
  },
};

for (const colorScheme of ['light', 'dark'] as const)
  for (const [id, layout] of Object.entries(LAYOUTS))
    test(`the ${id} layout as it looks (${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        width: 1440,
        height: 900,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': JSON.stringify({ layout }) },
      });
      await app.waitFor('id:panel-chat', { timeout: 20000 });
      if (id === 'chat') {
        await app.waitFor('id:history', { timeout: 10000 });
        await app.press('text:换成实拍素材、纹理和光效，镜头慢推');
        await app.waitFor('id:compare-side', { timeout: 10000 });
      }
      await app.wait(3500);
      await app.screenshot(`../out/studio-nsh/layout-${id}-${colorScheme}.png`);
    }, 60000);
