// An element's values follow the playhead with no request per frame: element_params is asked once for the element (and
// again when the document changes), and the values between keyframes are worked out in the Studio from its stops
// (features/param-now.ts, features/params-sync.ts). A scrub across the play bar asks for nothing, and the rows still
// show the values there. A baked value of 600 keyframes unfolds to a list that makes only the rows near its window,
// opened at the playhead's keyframe, with a press back to it. Light and dark; pictures in out/studio-nsh/.
// Against a running `moga serve` (moga.server below names its address): nsh test --target web test/params-sync.test.tsx
import { expect, open, test, type App } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const storage = {
  'moga.server': SERVER,
  'moga.ask-analytics': 'off',
  'moga.settings': ZH,
  'moga.launcher': 'off',
  'moga.tabs': JSON.stringify({ width: 320, params: true }),
  'moga.params': JSON.stringify({ snap: false }),
};
const asked = (app: App) => app.requests().filter((r) => r.url.includes('element_params')).length;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a scrub asks for no element_params, and the values still follow it (${colorScheme})`, async () => {
    const app = await open('./params-entry.tsx', { locale: 'zh-CN', width: 1600, height: 1000, colorScheme, network: 'live', storage });
    await app.waitFor('id:rail-chat', { timeout: 30000 });
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:param-row-angle', { timeout: 15000 });
      await app.wait(1500);
      const before = asked(app);
      expect(before >= 1).toBe(true);
      const shown = () => Number(app.accessibility('id:param-angle-field')?.value);
      const start = shown();
      // across the play bar in a run of short drags: each lands on another frame
      for (let i = 0; i < 8; i++) {
        await app.drag('id:playbar', { x: 40 + i * 6 });
        await app.wait(120);
      }
      await app.wait(800);
      expect(asked(app)).toBe(before);
      expect(shown() > start).toBe(true);
      // A drag in points ends on different frames at different window widths.
      // Sample frame 76 of the 90° → 225° curve on the same clock everywhere.
      await app.clear('id:clock');
      await app.type('id:clock', '2.53');
      await app.submit('id:clock');
      await app.waitUntil(() => Math.round(shown()) === 220);
      expect(asked(app)).toBe(before);
      await app.screenshot(out(`params-scrub-${colorScheme}`));
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 120000);

  test(`600 keyframes unfold to a list that makes only those near its window (${colorScheme})`, async () => {
    const app = await open('./params-entry.tsx', { locale: 'zh-CN', width: 1600, height: 1000, colorScheme, network: 'live', storage });
    await app.waitFor('id:rail-chat', { timeout: 30000 });
    await app.keyboard.press('f10');
    try {
      await app.waitFor('id:param-row-angle', { timeout: 20000 });
      await app.wait(1000);
      await app.press('id:param-stops-toggle-angle');
      await app.waitFor('id:param-stops-angle', { timeout: 10000 });
      await app.wait(800);
      // how many of the 600 keyframe rows exist now (one every 4 frames)
      const made = () => Array.from({ length: 600 }, (_, i) => app.count(`id:param-stop-angle-${i * 4}`)).reduce((a, b) => a + b, 0);
      expect(made() > 0).toBe(true);
      expect(made() < 80).toBe(true);
      // a keyframe pressed takes the playhead there; scrolled far away, the press on 到播放头 brings it back
      await app.press('id:param-stop-angle-0');
      await app.wait(600);
      await app.scroll('id:param-stops-angle', 9000);
      await app.wait(600);
      expect(app.shows('id:param-stop-angle-0')).toBe(false);
      await app.press('id:param-stops-here-angle');
      await app.wait(800);
      expect(app.shows('id:param-stop-angle-0')).toBe(true);
      expect(made() < 80).toBe(true);
      await app.screenshot(out(`params-long-${colorScheme}`));
    } finally {
      await app.keyboard.press('f11');
      await app.wait(1500);
    }
  }, 120000);
}
