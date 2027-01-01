// The controls under the play bar stay on one line (play-row.tsx): with no room for every word, 批注, 发送 and the volume
// go down to their icons, and come back with the room. 批注 and 发送 are one split button, and undo and redo are in the
// preview's header, not here.
import { expect, test } from 'nsh/test';
import { open } from './studio';
import { quiet } from './place';
import { openWords } from './words';

const stack = (id: string) => ({ t: 'stack', id, tabs: [id] });
/** The preview beside the library, so wide. */
const beside = (preview: number) => ({
  'moga.settings': JSON.stringify({ ui: 'zh-CN', send: 'enter' }),
  'moga.layout.v2': JSON.stringify({
    layout: { t: 'split', id: 'root', axis: 'row', kids: [stack('library'), stack('preview')] },
    fronts: {},
    sizes: { root: [1340 - preview, preview] },
    homes: {},
    floating: [],
  }),
});

for (const [preview, words] of [
  [960, true],
  [680, false],
] as const)
  test(`one line of controls, ${words ? 'in words' : 'as icons'}`, async () => {
    const app = await open('../App.tsx', { width: 1440, height: 900, locale: 'zh-CN', storage: beside(preview) });
    await app.staged({ timeout: 20000 });
    await quiet(app);
    await app.press('id:comment-frame');
    await openWords(app, 5000);
    await app.type('id:toolbar-draft', '再大一点');
    await app.press('id:toolbar-send');
    await app.waitUntil(() => !!app.accessibility('id:hand-feedback')?.label?.startsWith('发送 · '), { timeout: 5000 });
    await app.keyboard.press('escape');
    await app.wait(400);
    const at = (id: string) => app.layout(`id:${id}`)!;
    expect(at('tool-row').height).toBe(at('play').height);
    for (const id of ['comment-frame', 'hand-feedback', 'clock-chip', 'volume', 'loop']) expect(at(id).y).toBe(at('play').y);
    expect(at('loop').x + at('loop').width).toBeLessThan(at('tool-row').x + at('tool-row').width + 1);
    expect(app.texts().some((t) => t.startsWith('发送 · '))).toBe(words);
    // the two halves, a hair apart
    expect(at('hand-feedback').x - at('comment-frame').x - at('comment-frame').width).toBeLessThan(4);
    for (const id of ['preview-undo', 'preview-redo']) expect(at(id).y + at(id).height).toBeLessThan(at('stage-frame').y);
  }, 60000);
