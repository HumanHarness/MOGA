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
        await capture('full');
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
        await capture('custom');
        expect(app.shows('id:element-row-opener')).toBe(false);
        expect(app.shows('id:element-row-end')).toBe(true);
        await app.press('id:range-current');
        await capture('current');
        expect(app.shows('id:element-row-night')).toBe(false);
        await app.press('id:element-row-orbit');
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
      } finally {
        await app.keyboard.press('f7');
        await app.wait(500);
      }
    },
    90000,
  );
