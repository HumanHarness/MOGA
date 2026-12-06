// The preview's listening volume, beside the loop button: with room, a speaker that mutes and a slider beside it; in a
// narrow preview, a speaker that opens both, and both are remembered; the tool row stays on one line. At a desktop's and an iPad's size, light and dark.
// nsh test --target web test/volume.test.tsx, against a seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { quiet } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
// the conversation and the preview
const SIMPLE = JSON.stringify({
  layout: {
    t: 'split',
    id: 'root',
    axis: 'row',
    kids: [
      { t: 'stack', id: 'a', tabs: ['chat'] },
      { t: 'stack', id: 'b', tabs: ['preview'] },
    ],
  },
});
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const SIZES = { desktop: { width: 1440, height: 900 }, ipad: { width: 1180, height: 820 } };

type App = Awaited<ReturnType<typeof open>>;
const label = (app: App, id: string) => app.accessibility(`id:${id}`)?.label ?? '';
/** The tool row on one line: the pick tools level with play. */
const oneLine = (app: App) => {
  const mid = (id: string) => app.layout(`id:${id}`)!.y + app.layout(`id:${id}`)!.height / 2;
  return Math.abs(mid('pick-tool-lasso') - mid('play')) < 2;
};

for (const [size, box] of Object.entries(SIZES))
  for (const colorScheme of ['light', 'dark'] as const)
    test(`the volume mutes and turns down (${size}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        ...box,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': SIMPLE, 'moga.volume': '0.6' },
      });
      await app.waitFor('id:stage-ready', { timeout: 20000 });
      await quiet(app);
      await app.screenshot(out(`volume-${size}-${colorScheme}`));
      expect(app.shows('id:volume')).toBe(true);
      expect(oneLine(app)).toBe(true);
      // a desktop's preview has room: the slider is in the row, and the speaker mutes; an iPad's has not: the speaker
      // alone, which opens them
      const wide = size === 'desktop';
      expect(app.shows('id:volume-slider')).toBe(wide);
      expect(app.shows('id:volume-open')).toBe(!wide);
      if (!wide) {
        // the level it had last time, on the speaker and in what it opens
        expect(label(app, 'volume-open')).toBe('音量 60%');
        await app.press('id:volume-open');
        await app.waitFor('id:volume-popup', { timeout: 3000 });
        expect(app.texts()).toContain('60%');
      }
      await app.screenshot(out(`volume-open-${size}-${colorScheme}`));
      expect(label(app, 'volume-mute')).toBe('静音');

      // muted: the speaker says so; unmuted, the level comes back
      await app.press('id:volume-mute');
      await app.waitUntil(() => label(app, 'volume-mute') === '取消静音', { timeout: 3000 });
      expect(app.storage()['moga.muted']).toBe('1');
      if (!wide) expect(label(app, 'volume-open')).toBe('音量 0%');
      expect(oneLine(app)).toBe(true);
      await app.screenshot(out(`volume-muted-${size}-${colorScheme}`));
      await app.press('id:volume-mute');
      await app.waitUntil(() => label(app, 'volume-mute') === '静音', { timeout: 3000 });
      expect(app.storage()['moga.muted']).toBe('0');
      if (!wide) expect(app.texts()).toContain('60%');
    }, 90000);
