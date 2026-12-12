// Settings › Diagnostics: a log packed from one window while the focus moves to another is packed in the asking
// window's project and saved there; doctor's checks come back as the list Settings shows.
// nsh test --target web test/diagnostics-window.test.tsx (requests answered by the test).
import { expect, open, test } from 'nsh/test';

const base = 'http://127.0.0.1:8790/p/editor/api/ops/';
const counts = { entries: 3, errors: 1, fromDisk: 2, fromApp: 1 };

test('a log packed from one window is written in its project and saved there', async () => {
  const app = await open('./diagnostics-entry.tsx', {
    network: { ['POST ' + base + 'export_logs']: { delay: 400, body: { ok: true, result: { path: '/p/out/logs/moga-log-E-1234.json', counts } } } },
  });
  await app.keyboard.press('f5');
  await app.waitFor('text:saved//p/out/logs/moga-log-E-1234.json', { timeout: 10000 });
  expect(app.texts()).toContain('other saved/');
  expect(app.texts().some((t) => t.startsWith('said/saved ') && t.includes('/p/out/logs/moga-log-E-1234.json'))).toBe(true);
  const call = app.requests().find((r) => r.url.endsWith('/export_logs'))!;
  expect(call.url).toBe(base + 'export_logs');
  const body = JSON.parse(call.body!);
  expect([body.ref, Array.isArray(body.entries)]).toEqual(['E-1234', true]);
});

test('a refused log export reaches the caller with its words', async () => {
  const app = await open('./diagnostics-entry.tsx', {
    network: {
      ['POST ' + base + 'export_logs']: { delay: 400, body: { ok: false, error: 'invalid input for export_logs: ref must match pattern', ref: 'E-9999' } },
    },
  });
  await app.keyboard.press('f5');
  await app.waitFor('text:said/failed invalid input for export_logs: ref must match pattern', { timeout: 10000 });
  expect(app.texts()).toContain('saved/');
});

test("doctor's checks, asked in the focused window, are listed as they come", async () => {
  const checks = [
    { id: 'node', ok: true, detail: 'Node.js 26.1.0', need: 'Node.js 26.0 or newer runs MOGA' },
    { id: 'chromium', ok: false, detail: 'missing', need: 'Chromium renders', fix: 'npx playwright install chromium', fixable: true },
    { id: 'ffmpeg', ok: true, detail: 'ffmpeg 7', need: 'ffmpeg encodes' },
  ];
  const app = await open('./diagnostics-entry.tsx', {
    network: { ['POST ' + base + 'doctor']: { body: { ok: true, result: { ok: false, summary: 'Missing: chromium.', checks } } } },
  });
  await app.keyboard.press('f6');
  await app.waitFor('text:doctor/node:true,chromium:false,ffmpeg:true', { timeout: 10000 });
});
