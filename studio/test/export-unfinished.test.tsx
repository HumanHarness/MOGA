// An export cut off before MOGA was opened, in the Exports panel: how far it got; 继续导出 asks for the same render again;
// once its composition has changed, finishing it as it was or starting over is a person's choice; and it is given up only
// after a question. The requests are answered here. nsh test test/export-unfinished.test.tsx (--target web for pictures)
import { expect, open, test, type StubRequest } from 'nsh/test';
import { picture, THEMES } from './pictures';

const base = 'http://127.0.0.1:8790/p/editor/api/ops/';
const id = '100844d035785413';
const input = { composition: 'film', out: 'out/deep-sea.mp4', quality: 'final', scale: 1 };
const cut = { id, out: 'out/deep-sea.mp4', composition: 'film', input, started: '2026-12-27T16:53:09.308Z', done: 600, total: 3000, bytes: 447055 };

/** The panel of a project with one unfinished export, and what it asked for. `film`: the video of a render asked to
 * go on `continue`; asked for plainly, the render is refused as the composition has changed. */
async function panel(colorScheme: 'light' | 'dark') {
  let kept: object[] = [cut];
  const answer = (result: unknown) => ({ body: { ok: true, result } });
  const job = { id: 'render-1', kind: 'render', started: cut.started, done: 0, total: 3000 };
  const app = await open('./export-unfinished-entry.tsx', {
    platform: 'macos',
    locale: 'zh-CN',
    width: 460,
    height: 480,
    colorScheme,
    network: {
      [`POST ${base}unfinished_exports`]: ({ body }: StubRequest) => {
        if (JSON.parse(body!).drop) kept = [];
        return answer(kept);
      },
      [`POST ${base}render`]: ({ body }: StubRequest) => {
        if (JSON.parse(body!).unfinished !== 'continue')
          return answer({ ...job, status: 'failed', code: 'export/changed', error: 'the composition has changed since this export began' });
        kept = [];
        return answer({ ...job, status: 'done', done: 3000, result: { out: '/p/out/deep-sea.mp4', frames: 3000, seconds: 9 } });
      },
    } as never,
  });
  await app.waitFor(`id:export-continue-${id}`, { timeout: 10000 });
  const asked = (op: string) =>
    app
      .requests()
      .filter((r) => r.url === base + op)
      .map((r) => JSON.parse(r.body!) as Record<string, unknown>);
  return { app, asked, shot: (name: string) => picture(app, `../out/studio-nsh/export-unfinished-${name}-${colorScheme}.png`) };
}

for (const theme of THEMES) {
  test(`an unfinished export goes on, or as it was once its composition has changed ${theme}`, async () => {
    const { app, asked, shot } = await panel(theme);
    expect(app.texts().some((t) => t.includes('600') && t.includes('3000'))).toBe(true);
    await shot('kept');
    await app.press(`id:export-continue-${id}`);
    await app.waitFor(`id:export-restart-${id}`, { timeout: 5000 });
    await shot('changed');
    await app.press(`id:export-continue-${id}`);
    await app.waitUntil(() => !app.shows(`id:export-unfinished-${id}`), { timeout: 5000 });
    // the same render both times, the second one said to go on as it was
    const [plain, asWas] = asked('render');
    expect(plain).toMatchObject(input);
    expect('unfinished' in plain).toBe(false);
    expect(asWas).toEqual({ ...plain, unfinished: 'continue' });
  }, 60000);

  test(`an unfinished export is given up after a question ${theme}`, async () => {
    const { app, asked, shot } = await panel(theme);
    await app.press(`id:export-drop-${id}`);
    await app.waitFor('text:放弃这个导出？', { timeout: 5000 });
    expect(asked('unfinished_exports').some((a) => 'drop' in a)).toBe(false);
    await shot('drop');
    await app.press('text:放弃');
    await app.waitUntil(() => !app.shows(`id:export-unfinished-${id}`), { timeout: 5000 });
    expect(asked('unfinished_exports').filter((a) => a.drop === id).length).toBe(1);
  }, 60000);
}
