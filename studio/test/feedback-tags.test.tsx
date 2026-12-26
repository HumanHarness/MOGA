// On the Studio demo, add 像在呼吸 and 稍慢 on media:media/lime.webp first (verify-moga/features/feedback.md).
import { expect, open, test } from 'nsh/test';

const text = '标题出现太慢';
for (const colorScheme of ['light', 'dark'] as const)
  test(
    'complete a project tag, star and unstar it, close and reopen (' + colorScheme + ')',
    async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        width: 1440,
        height: 900,
        colorScheme,
        network: 'live',
        storage: {
          'moga.server': process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790',
          'moga.ask-analytics': 'off',
          'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
          'moga.launcher': 'off',
        },
      });
      const shot = async (name: string) => {
        await app.wait(400);
        await app.screenshot('../out/studio-nsh/feedback-' + name + '-' + colorScheme + '.png');
      };
      const wait = (id: string) => app.waitFor('id:' + id, { timeout: 15000 });
      await app.waitFor('id:stage-ready', { timeout: 60000 });
      await app.press('id:rail-chat');
      await app.press('id:hub-feedback');
      const row = 'id:feedback-list >> label:' + text;
      await app.waitFor(row, { timeout: 15000 });
      await app.press(row);
      await wait('feedback-open-thread');
      await app.press('id:feedback-open-thread');
      await app.waitFor('id:feedback-detail >> text:' + text, { timeout: 10000 });
      await wait('resolve-note');
      await shot('open');
      await app.press('id:feedback-tag-edit');
      await wait('feedback-shortcut-0');
      await app.press('id:feedback-shortcut-0');
      await wait('feedback-tag-0-remove');
      await app.type('id:feedback-tag-text', '呼吸');
      await wait('feedback-project-tag-0');
      expect(app.shows('id:feedback-project-tag-1')).toBe(false);
      expect(app.shows('id:feedback-shortcut-0')).toBe(false);
      await shot('tags');
      await app.press('id:feedback-project-tag-0');
      await wait('feedback-tag-1-remove');
      await wait('feedback-shortcut-1');
      expect(app.shows('id:feedback-shortcut-2')).toBe(false);
      await shot('applied');
      await app.press('id:feedback-tag-manage');
      await wait('feedback-save-0');
      await app.press('id:feedback-save-0');
      await wait('feedback-hide-2');
      await shot('saved');
      await app.press('id:feedback-hide-0');
      await app.press('id:feedback-hide-0');
      await app.press('id:feedback-tag-manage');
      await wait('feedback-shortcut-0');
      expect(app.shows('id:feedback-shortcut-1')).toBe(false);
      expect(app.shows('id:feedback-tag-1-remove')).toBe(true);
      await shot('hidden');
      const kept = Object.entries(app.storage()).find(([key]) => key.startsWith('moga.feedback-favorites.'));
      expect(JSON.parse(kept![1]).added).toEqual(['像在呼吸']);
      await app.press('id:feedback-tag-manage');
      await app.press('id:feedback-hide-0');
      await app.press('id:feedback-tag-manage');
      expect(app.shows('id:feedback-shortcut-0')).toBe(false);
      expect(app.shows('id:feedback-tag-1-remove')).toBe(true);
      await shot('unstarred');
      expect(JSON.parse(app.storage()[kept![0]]).added).toEqual([]);
      await app.type('id:feedback-tag-text', '轻一点');
      await app.press('id:feedback-tag-add');
      await wait('feedback-tag-2-remove');
      expect(app.shows('id:feedback-shortcut-0')).toBe(false);
      await app.press('id:feedback-tag-2-remove');
      await app.waitUntil(() => !app.shows('id:feedback-tag-2-remove'), { timeout: 10000 });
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
