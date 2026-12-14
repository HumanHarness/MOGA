// A discussion on the seeded teaser (node scripts/studio-seed.ts). Shortcuts never change the record.
import { expect, open, test } from 'nsh/test';

const text = '标题出现太慢';
for (const colorScheme of ['light', 'dark'] as const)
  test(
    'tags survive hiding shortcuts, closing and reopening (' + colorScheme + ')',
    async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        width: 1440,
        height: 900,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off' },
      });
      const shot = async (name: string) => {
        await app.wait(400);
        await app.screenshot('../out/studio-nsh/feedback-' + name + '-' + colorScheme + '.png');
      };
      const wait = (id: string) => app.waitFor('id:' + id, { timeout: 15000 });
      await app.waitFor('id:stage-ready', { timeout: 60000 });
      await app.press('id:rail-feedback');
      const row = 'id:feedback-list >> label:' + text;
      await app.waitFor(row, { timeout: 15000 });
      await app.press(row);
      await app.waitFor('id:said-card >> text:' + text, { timeout: 10000 });
      await wait('resolve-note');
      await shot('open');
      await app.press('id:feedback-tag-edit');
      await wait('feedback-shortcut-0');
      await app.press('id:feedback-shortcut-0');
      await wait('feedback-tag-0-remove');
      await app.type('id:feedback-tag-text', '像在呼吸');
      await app.press('id:feedback-tag-add');
      await wait('feedback-tag-1-remove');
      await shot('tags');
      await app.press('id:feedback-tag-manage');
      await app.press('id:feedback-hide-0');
      await app.press('id:feedback-hide-0');
      await app.press('id:feedback-tag-manage');
      expect(app.shows('id:feedback-shortcut-1')).toBe(false);
      expect(app.shows('id:feedback-tag-1-remove')).toBe(true);
      await shot('hidden');
      await app.press('id:feedback-tag-edit');
      await app.press('id:not-planned-note');
      await wait('reopen-note');
      expect(app.shows('id:feedback-tag-1-remove')).toBe(true);
      await shot('closed');
      await app.press('id:reopen-note');
      await wait('resolve-note');
      await shot('reopened');
      await app.press('id:feedback-tag-1-remove');
      await app.waitUntil(() => !app.shows('id:feedback-tag-1-remove'), { timeout: 10000 });
      await app.press('id:feedback-tag-0-remove');
      await app.waitUntil(() => !app.shows('id:feedback-tag-0-remove'), { timeout: 10000 });
    },
    200000,
  );
