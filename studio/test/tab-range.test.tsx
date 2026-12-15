import { expect, open, test } from 'nsh/test';

const server = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
for (const colorScheme of ['light', 'dark'] as const)
  test(
    'preview tab rows around the playhead · ' + colorScheme,
    async () => {
      const app = await open('./tab-range-entry.tsx', {
        locale: 'zh-CN',
        width: 1340,
        height: 880,
        colorScheme,
        network: 'live',
        storage: {
          'moga.server': server,
          'moga.ask-analytics': 'off',
          'moga.launcher': 'off',
          'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
          'moga.tabs': JSON.stringify({ width: 290 }),
        },
      });
      await app.waitFor('id:rail-chat', { timeout: 60000 });
      await app.keyboard.press('f6');
      try {
        await app.waitFor('id:element-row-orbit', { timeout: 20000 });
        const jump = async (time: string) => {
          await app.clear('id:clock');
          await app.type('id:clock', time);
          await app.submit('id:clock');
          await app.wait(400);
        };
        await jump('5');
        await app.wait(500);

        expect(app.shows('id:element-row-opener')).toBe(true);
        const capture = async (name: string) => {
          await app.wait(240);
          await app.screenshot('../out/studio-nsh/' + name + '-' + colorScheme + '.png');
        };
        await app.waitFor('id:track-fold-sky');
        await capture('full');
        await app.press('id:track-keys-sky');
        await app.waitUntil(() => !app.shows('id:element-row-opener'));
        expect(app.shows('id:element-row-sun')).toBe(true);
        expect(app.shows('id:element-row-orbit')).toBe(true);
        await app.waitFor('id:param-row-x');
        expect(app.shows('id:param-row-y')).toBe(false);
        expect(app.shows('id:element-time-orbit')).toBe(false);
        await capture('track-keys');
        await app.press('id:param-focus-x');
        await app.waitFor('id:playbar-property');
        await app.press('id:track-keys-sky');
        await app.waitFor('id:element-row-opener');
        await app.waitFor('id:element-time-orbit');
        await app.press('id:element-keys-orbit');
        await app.waitFor('id:param-row-x', { timeout: 10000 });
        expect(app.shows('id:param-row-y')).toBe(false);
        await app.press('id:param-focus-x');
        await app.waitFor('id:playbar-property');
        await capture('clip-keys');
        await app.press('id:param-stops-toggle-x');
        await app.waitFor('id:param-stop-x-30');
        await app.press('id:param-stop-x-30');
        await app.waitUntil(() => app.value('id:clock') === '0:03.00');
        expect(app.shows('id:param-ease-x-30')).toBe(false);
        await capture('track-stops');
        await app.press('id:param-stops-toggle-x');
        await jump('5');
        await app.keyboard.press('f8');
        await app.wait(550);
        await capture('track-narrow');
        await app.keyboard.press('f9');
        await app.wait(550);
        expect(app.shows('id:element-time-orbit')).toBe(false);
        expect(app.shows('id:param-stops-x')).toBe(false);
        await app.press('id:element-keys-orbit');
        await app.waitFor('id:param-row-y');
        await app.waitFor('id:element-time-orbit');
        await capture('track-values');
        await app.press('id:element-time-orbit');
        await app.waitFor('id:timing-start');
        await capture('track-time');
        await app.press('id:element-time-orbit');
        await app.press('id:element-adjust-orbit');
        await app.waitUntil(() => !app.shows('id:element-values-orbit'));
        await app.press('id:track-fold-sky');
        await app.waitUntil(() => !app.shows('id:element-row-orbit'));
        expect(app.shows('id:element-row-sun')).toBe(true);
        await app.press('id:track-fold-title');
        expect(app.shows('id:element-row-end')).toBe(false);
        await capture('folded');
        await app.press('id:track-select-light');
        expect(app.shows('id:preview-track-settings-light')).toBe(false);
        await app.press('id:track-adjust-light');
        await app.waitFor('id:preview-track-settings-light');
        await capture('track-settings');
        await app.press('id:track-adjust-light');
        await app.press('id:track-fold-sky');
        await app.waitFor('id:element-row-orbit');
        await app.press('id:range-toggle');
        await capture('after');
        expect(app.shows('id:range-band')).toBe(true);
        expect(app.shows('id:element-row-opener')).toBe(false);
        expect(app.shows('id:element-row-end')).toBe(false);
        expect(app.shows('id:element-row-night')).toBe(true);
        expect(app.shows('id:element-row-sun')).toBe(true);
        await app.press('id:range-options');
        await app.waitFor('id:range-current');
        await capture('options');
        const edit = async (side: string, value: string) => {
          const field = 'id:range-' + side;
          await app.press(field);
          await app.waitFor(field + '-input');
          await app.clear(field + '-input');
          await app.type(field + '-input', value);
          await app.submit(field + '-input');
          await app.wait(240);
        };
        await edit('before', '1');
        await edit('after', '3');
        await app.press('id:range-options');
        await app.waitFor('id:track-fold-title');
        expect(app.shows('id:element-row-end')).toBe(false);
        await app.press('id:track-fold-title');
        await app.waitFor('id:element-row-end');
        await app.press('id:range-options');
        await app.waitFor('id:range-current');
        await capture('custom');
        expect(app.shows('id:element-row-opener')).toBe(false);
        expect(app.shows('id:element-row-end')).toBe(true);
        await app.press('id:range-current');
        await capture('current');
        expect(app.shows('id:element-row-night')).toBe(false);
        await app.press('id:element-row-orbit');
        await app.waitFor('id:element-values-orbit');
        await capture('track-picked');
        expect(app.shows('id:pick-toolbar')).toBe(false);
        const parent = app.layout('id:track-select-sky')!;
        const child = app.layout('id:element-row-orbit')!;
        const attr = app.layout('id:param-row-x')!;
        expect(Math.abs(parent.x - child.x) < 2).toBe(true);
        expect(attr.x > child.x).toBe(true);
        await app.press('id:element-adjust-orbit');
        await jump('6');
        await capture('cut');
        expect(app.shows('id:element-row-orbit')).toBe(false);
        expect(app.shows('id:element-row-night')).toBe(true);
        expect(app.shows('id:range-locate')).toBe(true);
        await app.press('id:range-locate');
        await app.waitFor('id:element-row-orbit');
        await jump('11');
        await capture('empty');
        await app.press('id:range-all');
        await app.waitFor('id:element-row-opener');
        await jump('5');
        await app.press('id:element-row-sun');
        await app.waitFor('id:element-values-sun');
        await app.press('id:element-adjust-orbit');
        const key = (id: string) => 'id:element-values-' + id + ' >> id:param-key-toggle-x';
        await app.waitFor(key('orbit'));
        await app.waitFor(key('sun'));
        await app.press(key('orbit'));
        await app.waitUntil(() => app.accessibility(key('orbit'))?.name === '删掉这个关键帧', { timeout: 10000 });
        expect(app.accessibility(key('sun'))?.name).toBe('在这里加关键帧');
      } finally {
        await app.keyboard.press('f7');
        await app.wait(500);
      }
    },
    240000,
  );
