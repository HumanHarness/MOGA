// The history's compare, kept clean: how the frames are laid over each other (side by side, a wipe, onion skin), what
// they show and how they line up sit behind the gear in the panel's header; side by side stays side by side when the
// frames are pressed or dragged, and the changed elements can be outlined on both. A row whose details open under it keeps its top corners and joins them with small ones
// below, as a split button's halves meet. A code layer's own values read by the names, units and ranges its params
// declare.
// nsh test --target web test/compare-settings.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts, on
// 8790) with the steps chat-only-tune.test.tsx adds and a code layer with declared params (add_code's params).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const CHAT_ONLY = JSON.stringify({
  layout: {
    t: 'split',
    id: 'root',
    axis: 'row',
    kids: [
      { t: 'stack', id: 'a', tabs: ['chat', 'library'] },
      { t: 'stack', id: 'b', tabs: ['history'] },
    ],
  },
});
const MANY = '换成实拍素材、纹理和光效，镜头慢推';
const ONE = '结尾 logo 缓出放大进场';
const CODE = '代码层转慢一点、换成圆环、转进来';

const start = (colorScheme: 'light' | 'dark') =>
  open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': CHAT_ONLY, 'moga.compare-marks': 'off' },
  });

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the compare's settings behind the gear; side by side keeps when dragged, and outlines the changes (${colorScheme})`, async () => {
    const app = await start(colorScheme);
    await app.waitFor('id:history', { timeout: 20000 });
    await app.press(`text:${MANY}`);
    await app.waitFor('id:compare-side', { timeout: 10000 });
    await app.wait(2500);
    await app.screenshot(out(`compare-clean-${colorScheme}`));
    await app.press('id:compare-settings');
    await app.waitFor('id:compare-settings-menu', { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`compare-gear-${colorScheme}`));
    // the changed elements outlined on both frames, as a picked one is on the preview
    await app.press('id:compare-marks-chip');
    await app.press('id:compare-settings');
    await app.waitUntil(() => !app.shows('id:compare-settings-menu'), { timeout: 3000 });
    await app.waitUntil(() => app.count('id:compare-mark-after') > 0, { timeout: 8000 });
    await app.wait(800);
    await app.screenshot(out(`compare-marks-${colorScheme}`));
    // pressed or dragged across the frames: still side by side
    await app.drag('id:compare-drag >> nth=1', { x: -80, y: 0 });
    await app.wait(800);
    expect(app.shows('id:compare-side')).toBe(true);
    expect(app.shows('id:compare-wipe')).toBe(false);
  }, 90000);

  test(`a row opened joins what opens under it (${colorScheme})`, async () => {
    const app = await start(colorScheme);
    await app.waitFor('id:history', { timeout: 20000 });
    await app.press(`text:${ONE}`);
    await app.waitFor('id:compare-inline', { timeout: 10000 });
    await app.wait(2500);
    await app.screenshot(out(`row-joined-${colorScheme}`));
  }, 90000);

  test(`a code layer's values by the names its params declare (${colorScheme})`, async () => {
    const app = await start(colorScheme);
    await app.waitFor('id:history', { timeout: 20000 });
    await app.press(`text:${CODE}`);
    await app.waitFor('id:compare-inline', { timeout: 10000 });
    await app.waitFor('text:转速 (圈/秒)', { timeout: 10000 });
    await app.waitFor('text:样式', { timeout: 5000 });
    await app.wait(1500);
    await app.screenshot(out(`code-params-${colorScheme}`));
  }, 90000);
}
