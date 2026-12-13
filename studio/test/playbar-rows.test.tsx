// The rows over the play bar's track, in their order: what was said on top, an element's keyframes under it, then the
// track; the controls stay in their row under it. In the params demo's element tab (rows-entry.tsx): its
// keyframes, and a comment on a stretch, a good and a bad note together (one chip) and a comment.
// Pictures land in out/studio-nsh/playbar-rows-*.png. nsh test --target web test/playbar-rows.test.tsx
import { expect, open, test } from 'nsh/test';
import { said as find } from './said';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`what was said sits over the keyframes, over the track (${colorScheme})`, async () => {
    const app = await open('./rows-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.tabs': JSON.stringify({ width: 320 }),
        'moga.params': JSON.stringify({ mode: 'attrs', snap: true }),
      },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:playbar-keys', { timeout: 15000 });
      await app.keyboard.press('f8');
      // (its own icon, or a row in a chip's list once runs before this one left more said at the same place)
      await find(app, '旋转这段太快，看不清', 10000);
      if (app.shows('id:tick-cluster-list')) await app.keyboard.press('Escape');
      await app.wait(1500);
      const said = app.layout('id:playbar-ticks')!;
      const keys = app.layout('id:playbar-keys')!;
      const track = app.layout('id:playbar')!;
      // top to bottom: what was said, the keyframes, the track; all as wide as the track
      expect(said.y + said.height).toBeLessThanOrEqual(keys.y + 1);
      expect(keys.y + keys.height).toBeLessThanOrEqual(track.y + 2);
      // with room between them: the playhead's head and the others' faces over the track stay clear of the rows
      expect(keys.y - (said.y + said.height)).toBeGreaterThanOrEqual(7);
      expect(track.y - (keys.y + keys.height)).toBeGreaterThanOrEqual(4);
      expect(Math.abs(said.width - keys.width)).toBeLessThanOrEqual(2);
      // the good and the bad note at 1.5 s: one chip
      expect(app.shows('id:playbar-ticks >> id:tick-cluster')).toBe(true);
      // the controls stay in their row under the track: the rows over it grow the bar upward only
      const play = app.layout('id:play')!;
      expect(play.y).toBeGreaterThanOrEqual(track.y + track.height - 2);
      await app.screenshot(out(`playbar-rows-${colorScheme}`));
      // (notes outlive the demo composition, so a second run adds more: the first chip)
      await app.press('id:playbar-ticks >> id:tick-cluster >> nth=0');
      await app.waitFor('id:tick-cluster-list', { timeout: 3000 });
      await app.wait(400);
      await app.screenshot(out(`playbar-rows-cluster-${colorScheme}`));
      await app.keyboard.press('Escape');
    } finally {
      await app.keyboard.press('f7');
      await app.wait(800);
    }
  }, 90000);
