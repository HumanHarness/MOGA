import { expect, open, test } from 'nsh/test';

test('a personal preset appears after saving and a late deletion error stays in the window that asked', async () => {
  const base = 'http://127.0.0.1:8790/p/editor/api/ops/';
  const preset = { id: 'soft', name: 'Soft', ease: 'linear', updated: 12 };
  const list = { presets: [preset], synced: true };
  const app = await open('./curve-presets-entry.tsx', {
    locale: 'en',
    network: {
      ['POST ' + base + 'list_tokens']: { body: { ok: true, result: [] } },
      ['POST ' + base + 'curve_presets']: { body: { ok: true, result: { presets: [], synced: false } } },
      ['POST ' + base + 'save_curve_preset']: { delay: 800, body: { ok: true, result: { ...list, preset } } },
      ['POST ' + base + 'delete_curve_preset']: { delay: 800, body: { ok: false, error: 'Could not delete', ref: 'E-1234' } },
    },
  });
  await app.press('id:curve-presets');
  await app.type('id:curve-save-name', 'Soft');
  await app.press('id:curve-save');
  await app.press('id:curve-save-mine');
  await app.keyboard.press('f6');
  await app.waitFor('id:curve-preset-mine-0');
  expect(app.texts().some((s) => s.startsWith('editor/') && s.includes('Soft'))).toBe(true);
  expect(app.shows('text:other/')).toBe(true);
  expect(app.shows('id:curve-group-mine-note')).toBe(false);
  await app.keyboard.press('f7');
  await app.rightClick('id:curve-preset-mine-0');
  await app.press('id:curve-delete-mine');
  await app.keyboard.press('f6');
  await app.waitFor('text:editor/Could not delete');
  expect(app.shows('text:other/')).toBe(true);
  expect(app.shows('id:curve-preset-mine-0')).toBe(true);
  expect(
    app
      .requests()
      .filter((r) => r.url.includes('curve_preset'))
      .map((r) => [r.url, JSON.parse(r.body!)]),
  ).toEqual([
    [base + 'curve_presets', {}],
    [base + 'save_curve_preset', { name: 'Soft', ease: 'linear' }],
    [base + 'delete_curve_preset', { id: 'soft' }],
  ]);
});

test('an old list cannot undo a save or deletion, and reopening still refreshes personal presets', async () => {
  const base = 'http://127.0.0.1:8790/p/editor/api/ops/';
  const saved = { id: 'soft', name: 'Soft', ease: 'linear', updated: 1 };
  const remote = { ...saved, id: 'remote', name: 'From another computer', updated: 2 };
  const other = base.replace('/editor/', '/other/');
  let otherOpens = 0;
  const list = (presets: (typeof saved)[], delay = 0) => ({ delay, body: { ok: true, result: { synced: true, presets } } });
  const tokens = { body: { ok: true, result: [] } };
  const app = await open('./curve-presets-entry.tsx', {
    network: {
      ['POST ' + base + 'list_tokens']: tokens,
      ['POST ' + other + 'list_tokens']: tokens,
      ['POST ' + base + 'curve_presets']: list([], 2000),
      ['POST ' + other + 'curve_presets']: () => (++otherOpens === 1 ? list([saved], 2000) : list([remote])),
      ['POST ' + base + 'save_curve_preset']: { body: { ok: true, result: { preset: saved, presets: [saved], synced: true } } },
      ['POST ' + other + 'delete_curve_preset']: { body: { ok: true, result: { deleted: saved.id, presets: [], synced: true } } },
    },
  });
  await app.press('id:curve-presets');
  await app.type('id:curve-save-name', saved.name);
  await app.press('id:curve-save');
  await app.press('id:curve-save-mine');
  await app.waitFor('label:Soft');
  await app.wait(2100);
  expect(app.shows('label:Soft')).toBe(true);
  await app.keyboard.press('escape');
  await app.keyboard.press('f8');
  await app.press('id:curve-presets');
  await app.rightClick('id:curve-preset-mine-0');
  await app.press('id:curve-delete-mine');
  await app.waitUntil(() => !app.shows('label:Soft'));
  await app.wait(2100);
  expect(app.shows('label:Soft')).toBe(false);
  await app.keyboard.press('escape');
  await app.press('id:curve-presets');
  await app.waitFor('label:From another computer');
});
