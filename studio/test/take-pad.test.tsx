// With a fresh project containing only engine/fixture/source/layers.tsx as compositions/layers.tsx,
// MOGA_SERVER pointing at its server and a working engine preview: nsh test --target web test/take-pad.test.tsx.
// Stop at Cancel so this journey can run without writing to the composition.
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';

test('a drag records both axes on the selected layer, with a review before any edit', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1500,
    height: 920,
    network: 'live',
    storage: {
      'moga.server': SERVER,
      'moga.ask-analytics': 'off',
      'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
      'moga.launcher': 'off',
      'moga.library-view': 'list',
    },
  });
  await app.waitFor('id:tsx-phase-ready', { timeout: 50000 });
  await app.press('id:rail-library');
  await app.waitFor('id:tsx-layer-badge');
  await app.press('id:tsx-layer-badge');
  await app.waitFor('id:take-open', { timeout: 30000 });
  expect(app.shows('id:take-pad')).toBe(false);
  await app.press('id:take-open');
  await app.waitFor('id:take-pad');
  expect(app.shows('id:take-apply')).toBe(false);
  const pad = app.layout('id:take-pad')!;
  await app.drag('id:take-pad', { x: Math.round(-pad.width * 0.29), y: Math.round(-pad.height * 0.24) });
  // Leave a pause after release. A slow test device might already have reached the end of the layer.
  await app.wait(200);
  if (app.shows('id:take-stop')) await app.press('id:take-stop');
  await app.waitFor('id:take-review');
  expect(app.shows('id:take-apply')).toBe(true);
  await app.press('id:take-redo');
  await app.waitFor('id:take-stop');
  expect(app.shows('id:take-apply')).toBe(false);
  await app.press('id:take-cancel');
  await app.waitFor('id:take-open');
  expect(app.shows('id:take-pad')).toBe(false);
  expect(app.shows('id:tsx-refused')).toBe(false);
}, 110000);
