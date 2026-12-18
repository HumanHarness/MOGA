// A test-only entry: the app, plus F6, which opens a conversation holding what live sync shows for a request sent to
// another device (ops/live-asks.ts show, ops/live-fence.ts noteFenced): one whose outcome nobody can confirm after
// two changes landed under it, and one whose result was not written because it was cancelled meanwhile. For pictures.
import { keymap } from 'nsh';
import { here } from '../scope';
import { chat } from '../store';
import { showChat } from '../features/hub-view';
import '../App';

const at = '2026-12-18T09:00:00.000Z';
keymap.bind(
  {
    f6: () =>
      here().run(() => {
        showChat();
        chat.set({
          id: 'caskshot',
          title: '片头加标题',
          engine: 'claude',
          messages: [
            { id: 'a1', role: 'user', text: '把片头标题改成「夏日旅行」，再加一段淡入', at },
            {
              id: 'a1-reply',
              role: 'agent',
              text: 'Desk：无法确认是否已执行',
              at,
              status: 'error',
              error: '无法确认是否已执行',
              unknown: {
                ask: 'a1',
                commits: [
                  {
                    rev: 3,
                    commits: [
                      { op: 'set_param', message: '片头标题' },
                      { op: 'add_keyframe', message: '淡入' },
                    ],
                  },
                ],
                actions: ['confirm', 'abandon'],
              },
            },
            { id: 'a2', role: 'user', text: '把结尾的音乐换成轻一点的', at },
            {
              id: 'a2-fenced',
              role: 'agent',
              text: '',
              at,
              status: 'error',
              error: 'this request ran, but it was cancelled meanwhile: its result was not written',
              code: 'ask/cancelled',
            },
          ],
        } as never);
      }),
  },
  { when: 'always' },
);
