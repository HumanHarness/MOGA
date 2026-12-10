import { expect, open, test } from 'nsh/test';

test('closing the launch window during the splash finishes the launch for the surviving window', async () => {
  const app = await open('../App.tsx', {
    clock: {},
    platform: 'macos',
    storage: { 'moga.ask-analytics': 'off', 'moga.seen-version': '0.0.1' },
  });
  app.clock.pause();
  await app.waitFor('id:splash');
  await app.keyboard.press('mod+shift+n');
  await app.waitUntil(() => app.windowIds().includes('window-1'));
  expect(app.shows('id:splash')).toBe(true);
  await app.window('main').pressClose();
  expect(app.windowIds()).toContain('window-1');
  expect(app.shows('id:splash')).toBe(false);
  await app.clock.runFor(500);
  await app.waitFor('id:changelog-dialog');
  expect(app.viewStyle('id:launch-logo')?.opacity).toBe(1);
});

test('closing the original project after launch keeps the other project on its composition and frame', async () => {
  const ok = (result: unknown) => ({ body: { ok: true, result } });
  const a = { id: 'a', dir: '/a', name: 'Project A', compositions: [], assets: [], langs: [] };
  const b = { ...a, id: 'p000000000b', dir: '/b', name: 'Project B', compositions: [{ name: 'film', title: 'Film B', duration: 10 }] };
  const app = await open('../App.tsx', {
    platform: 'windows',
    width: 1440,
    height: 900,
    clock: {},
    storage: { 'moga.launcher': 'off', 'moga.windows': JSON.stringify([b.id]), 'moga.ask-analytics': 'off', 'moga.setup': 'done' },
    network: {
      'POST */api/ops/beta': ok({ unlocked: true }),
      'POST http://127.0.0.1:8790/api/ops/info': ok(a),
      [`POST */p/${b.id}/api/ops/info`]: ok(b),
      'POST */api/ops/timeline': ok({
        composition: 'film',
        duration: 10,
        fps: 30,
        width: 1920,
        height: 1080,
        compositions: [],
        tracks: [],
        notes: [],
        examples: [],
      }),
      'POST */api/ops/browse': ok({ folder: '', folders: [], items: [], counts: {} }),
      'POST */api/ops/list_*': (request) => ok(request.url.endsWith('/list_projects') ? [a, b] : []),
    },
  });
  await app.waitFor('id:tab-composition-film');
  await app.waitUntil(() => !app.shows('id:splash'));
  await app.keyboard.press('shift+right');
  await app.waitUntil(() => app.value('id:clock') === '0:06.00');
  app.clock.pause();
  await app.window('main').pressClose();
  expect(app.windowIds()).toEqual([`project-${b.id}`]);
  expect(app.shows('id:splash')).toBe(false);
  expect(app.shows('id:tab-composition-film')).toBe(true);
  expect(app.value('id:clock')).toBe('0:06.00');

  await app.openWithUrl(`moga://open?local=${b.id}&t=3`);
  await app.waitUntil(() => app.value('id:clock') === '0:03.00');
});
