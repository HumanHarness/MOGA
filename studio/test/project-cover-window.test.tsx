import { expect, open, test } from 'nsh/test';

const base = 'http://127.0.0.1:8790/p/editor/api/ops/';
const result = { composition: 'main', t: 1.25, cover: { light: 'out/cover/light.webp', dark: 'out/cover/dark.webp' } };
const failed = { delay: 800, body: { ok: false, error: 'No cover', ref: 'E-1234' } };
const reads = (delay: number) =>
  Object.fromEntries(
    ['list_examples', 'list_templates', 'list_references', 'list_media'].map((op) => [
      'POST ' + base + op,
      { delay, body: { ok: true, result: op === 'list_media' ? [{ name: 'editor.png', path: 'media/editor.png', kind: 'image', bytes: 12 }] : [] } },
    ]),
  );

test('a cover saved after switching projects updates its original Home card and skips the replacement refresh', async () => {
  const app = await open('./project-cover-entry.tsx', { network: { ['POST ' + base + 'set_cover']: { delay: 800, body: { ok: true, result } } } });
  await app.keyboard.press('f5');
  await app.waitUntil(() => app.requests().some((r) => r.url === base + 'set_cover'));
  await app.keyboard.press('f7');
  await app.waitFor('text:card/updated');
  expect(app.requests().some((r) => r.url.includes('/replacement/api/ops/'))).toBe(false);
  expect(app.shows('text:replacement/unchanged')).toBe(true);
  expect(app.texts()).toContain('notice/');
});

test('switching projects during the cover refresh suppresses its success notice', async () => {
  const app = await open('./project-cover-entry.tsx', { network: { ...reads(800), ['POST ' + base + 'set_cover']: { body: { ok: true, result } } } });
  await app.keyboard.press('f5');
  await app.waitUntil(() => app.requests().some((r) => r.url === base + 'list_examples'));
  await app.keyboard.press('f7');
  await app.wait(950);
  expect(app.texts()).toContain('notice/');
  expect(app.texts()).toContain('other/');
  expect(app.texts()).toContain('media/replacement.png');
  expect(app.shows('text:card/updated')).toBe(true);
});

test('a late cover error stays out of the replacement project', async () => {
  const app = await open('./project-cover-entry.tsx', {
    network: { ['POST ' + base + 'set_cover']: failed },
  });
  await app.keyboard.press('f5');
  await app.waitUntil(() => app.requests().some((r) => r.url === base + 'set_cover'));
  await app.keyboard.press('f7');
  await app.wait(950);
  expect(app.texts()).toContain('error/');
  expect(app.shows('text:card/unchanged')).toBe(true);
});

test('changing window focus keeps the cover refresh and success notice in the original editor', async () => {
  const app = await open('./project-cover-entry.tsx', {
    locale: 'zh-CN',
    network: { ...reads(0), ['POST ' + base + 'set_cover']: { delay: 400, body: { ok: true, result } } },
  });
  await app.keyboard.press('f5');
  await app.waitFor('text:notice/已设为封面：Main');
  expect(app.texts()).toContain('media/editor.png');
  expect(app.texts()).toContain('other/');
  expect(app.shows('text:card/updated')).toBe(true);
  expect(
    app
      .requests()
      .filter((r) => r.url.endsWith('/set_cover'))
      .map((r) => [r.url, JSON.parse(r.body!)]),
  ).toEqual([[base + 'set_cover', { composition: 'main', t: 1.25 }]]);
  expect(app.requests().some((r) => r.url === base + 'list_examples')).toBe(true);
  expect(app.requests().some((r) => r.url.includes('/p/other/'))).toBe(false);
});

test('a failed save reports its reference to the original editor after focus changes', async () => {
  const app = await open('./project-cover-entry.tsx', { network: { ['POST ' + base + 'set_cover']: failed } });
  await app.keyboard.press('f5');
  await app.waitFor('text:error/E-1234');
  expect(app.texts()).toContain('other error/');
  expect(app.shows('text:card/unchanged')).toBe(true);
});
