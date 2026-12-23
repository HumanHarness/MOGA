// 套用外观到 on a text clip's menu: each scope with how many texts it reaches, one call each; the project's font asks
// first with how many texts in how many compositions.
import { expect, open, test } from 'nsh/test';

const base = 'http://127.0.0.1:8790/api/ops/';
const ok = (result: unknown) => ({ body: { ok: true, result } });
const started = () =>
  open('./apply-look-menu-entry.tsx', {
    platform: 'macos',
    width: 480,
    height: 500,
    locale: 'zh-CN',
    network: {
      [`POST ${base}apply_look`]: ok({
        texts: 7,
        changed: 2,
        compositions: [
          { composition: 'film', texts: 4, changed: 2 },
          { composition: 'intro', texts: 3, changed: 0 },
        ],
      }),
    } as never,
  });
type App = Awaited<ReturnType<typeof started>>;
const asked = (app: App) =>
  app
    .requests()
    .filter((r) => r.url === base + 'apply_look')
    .map((r) => JSON.parse(r.body!) as Record<string, unknown>);
const choose = async (app: App, label: string) => {
  await app.keyboard.press('f7');
  await app.rightClick('id:caption');
  await app.waitUntil(() => app.menu() !== null);
  await app.chooseMenuItem(`套用外观到 > ${label}`);
};
const says = (app: App, text: string) => app.texts().some((t) => t.includes(text));

test("a caption's look goes to the rest of its track, or to every captions track, each counted", async () => {
  const app = await started();
  await choose(app, '这条轨道的其余文字（2 段）');
  await app.waitUntil(() => asked(app).length === 1);
  expect(asked(app)[0]).toEqual({ composition: 'compositions/film.tsx', from: 'captions/c1', scope: 'track' });
  await app.waitUntil(() => says(app, '已套用到 2 段文字'));
  // the title beside a video is not a captions track
  await choose(app, '所有字幕轨道（3 段）');
  await app.waitUntil(() => asked(app).length === 2);
  expect(asked(app)[1]!.scope).toBe('tracks');
});

test('the font for every text in the project asks first, saying how many', async () => {
  const app = await started();
  await choose(app, '把字体套用到整个工程的文字…');
  await app.waitUntil(() => says(app, '2 个合成里的 7 段文字'));
  expect(asked(app)).toEqual([{ composition: 'compositions/film.tsx', from: 'captions/c1', scope: 'project', attrs: ['font', 'fontWeight'], dry: true }]);
  await app.press('text:套用');
  await app.waitUntil(() => asked(app).length === 2);
  expect(asked(app)[1]!.dry).toBeUndefined();
});
