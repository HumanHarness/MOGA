import { expect, open, test } from 'nsh/test';

const at = (project: string, op: string) => `http://127.0.0.1:8790/p/${project}/api/ops/${op}`;
const listing = { body: { ok: true, result: { items: [], folders: [], counts: {}, tags: [], folder: '' } } };

for (const [op, input, result, pending, done] of [
  ['link_codebase', { url: 'ssh://fixture.invalid/cards' }, { name: 'cards', files: 3 }, 'Cloning', 'Linked the codebase cards (3 files)'],
  ['link_codebase', { path: '/missing/folder' }, null, '', 'E-1234'],
] as const)
  test(`the library links ${JSON.stringify(input)} in its originating window`, async () => {
    const app = await open('./link-sources-entry.tsx', {
      width: 1000,
      height: 750,
      locale: 'en',
      network: {
        ['POST ' + at('author', op)]: { delay: 1200, body: result ? { ok: true, result } : { ok: false, error: 'Missing folder', ref: 'E-1234' } },
        ['POST ' + at('author', 'browse')]: listing,
        ['POST ' + at('other', 'browse')]: listing,
      },
    });
    const calls = (project: string, name: string) => app.requests().filter((r) => r.url === at(project, name));
    const field = 'id:codebase-path';
    await app.waitFor(field);
    await app.type(field, Object.values(input)[0]!);
    await app.press('id:codebase-link');
    if (pending) expect(app.texts().some((s) => s.startsWith(pending))).toBe(true);
    await app.keyboard.press('f6');
    const before = calls('author', 'browse').length;
    const elsewhere = calls('other', 'browse').length;
    await app.waitUntil(() => app.texts().some((s) => s.startsWith(done)));
    expect(calls('author', 'browse').length > before).toBe(true);
    expect(calls('author', op).map((r) => r.body)).toEqual([JSON.stringify(input)]);
    expect(calls('other', 'browse').length).toBe(elsewhere);
    expect(app.shows(field)).toBe(!result);
    expect(app.shows('text:other: /other/draft true quiet clear')).toBe(true);
  });

test('a web page that is no repository is refused, and nothing is asked of the server', async () => {
  const app = await open('./link-sources-entry.tsx', {
    width: 1000,
    height: 750,
    locale: 'en',
    network: { ['POST ' + at('author', 'browse')]: listing, ['POST ' + at('other', 'browse')]: listing },
  });
  const field = 'id:codebase-path';
  await app.waitFor(field);
  await app.type(field, 'https://fixture.invalid');
  await app.press('id:codebase-link');
  await app.waitUntil(() => app.texts().some((s) => s.startsWith('https://fixture.invalid is a web page')));
  expect(app.requests().some((r) => r.url === at('author', 'link_codebase'))).toBe(false);
  expect(app.shows(field)).toBe(true);
});
