// Serve a throwaway project on port 8849 after seeding it with node test/mention-sources.ts <project> <code folder>.
import { expect, open, test } from 'nsh/test';
import type { Codebase, Site } from '../api';

test('picking a linked codebase, its file and a saved site from the composer', async () => {
  const app = await open('../App.tsx', {
    width: 1440,
    height: 900,
    network: 'live',
    storage: {
      'moga.server': 'http://127.0.0.1:8849',
      'moga.launcher': 'off',
      'moga.setup': 'done',
      'moga.ask-analytics': 'off',
    },
  });
  const composer = 'id:composer';
  const chips = composer + ' >> id:draft-chip';
  const reads = (name: string) => app.requests().filter((r) => r.url.endsWith('/api/ops/' + name));
  await app.waitFor(composer, { timeout: 20000 });
  const choices = [
    ['fixture-code', 'codebase:fixture-code'],
    ['Badge', 'code:fixture-code/Badge.tsx'],
    ['specimen', 'site:fixture-site'],
  ] as const;
  for (const [index, [query, key]] of choices.entries()) {
    expect(reads('list_codebases').length).toBe(index);
    expect(reads('list_sites').length).toBe(index);
    await app.type(composer, '@');
    await app.waitFor('id:suggestions');
    await app.type(composer, query);
    await app.waitFor('id:option-' + key, { timeout: 5000 });
    await app.press('id:option-' + key);
    await app.waitUntil(() => app.count(chips) === index + 1 && !app.shows('id:suggestions'));
    for (const name of ['list_codebases', 'list_sites']) {
      expect(reads(name).length).toBe(index + 1);
      expect(reads(name)[index]?.body).toBe('{}');
    }
  }
}, 60000);

test('each source answers independently in the window that opened @', async () => {
  const base = 'http://127.0.0.1:8790/p/author/api/ops/';
  const code: Codebase = { name: 'fixture-code', path: '/local', files: 1, tokens: [], styles: 0, components: 1 };
  const site: Site = {
    name: 'fixture-site',
    title: 'Local specimen',
    url: 'http://fixture.invalid/',
    captured: '2026-01-01T00:00:00Z',
    shots: {},
    style: { description: '', colors: [], vars: {}, fonts: [], radii: [], headings: [], buttons: [] },
  };
  const failed = { body: { ok: false, error: 'source unavailable' } };
  let opens = 0;
  let siteReads = 0;
  const app = await open('./mention-sources-entry.tsx', {
    width: 900,
    height: 700,
    clock: {},
    network: {
      ['POST ' + base + 'list_codebases']: () => (++opens === 2 ? failed : { body: { ok: true, result: [code] } }),
      ['POST ' + base + 'list_sites']: () => (++siteReads === 3 ? failed : { delay: 800, body: { ok: true, result: [site] } }),
      ['POST ' + base + 'browse']: { body: { ok: true, result: { items: [] } } },
    },
  });
  const codeOption = 'id:option-codebase:fixture-code';
  const siteOption = 'id:option-site:fixture-site';
  const composer = 'id:composer';
  await app.type(composer, '@');
  await app.waitFor(codeOption);
  expect(app.shows(siteOption)).toBe(false);
  await app.type(composer, 'fixture');
  await app.keyboard.press('f6');
  await app.waitFor(siteOption);
  expect(app.shows('text:other: 0 codebases, 0 sites')).toBe(true);
  await app.waitUntil(() => app.requests().some((r) => r.url.endsWith('/browse') && r.body?.includes('"q"')));
  const searches = app.requests().filter((r) => r.url.endsWith('/browse') && r.body?.includes('"q"'));
  expect(searches.map((r) => r.url)).toEqual([base + 'browse']);
  expect(JSON.parse(searches[0]!.body!).q).toBe('fixture');
  await app.press(siteOption);
  await app.type(composer, '@');
  await app.waitUntil(() => app.shows(siteOption) && !app.shows(codeOption));
  await app.press(siteOption);
  await app.type(composer, '@');
  await app.waitUntil(() => app.shows(codeOption) && !app.shows(siteOption));
  expect(app.shows('text:other: 0 codebases, 0 sites')).toBe(true);
});
