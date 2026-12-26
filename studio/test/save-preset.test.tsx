// A layer's nodes saved as a preset, and exported as a file, from its row's own menu without the graph view opened
// (features/save-preset.tsx, issue 2978). The pictures: save-preset-shots.test.tsx.
import { expect, test } from 'nsh/test';
import { quiet } from './place';
import { open, type Studio } from './studio';

const BADGE = 'id:tsx-layer-badge';
const sent = (app: Studio, op: string) =>
  app
    .requests()
    .filter((r) => r.url.endsWith('/api/ops/' + op))
    .map((r) => JSON.parse(r.body!) as Record<string, unknown>);

async function started() {
  const app = await open('./save-preset-entry.tsx', {
    platform: 'linux',
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    storage: { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }) },
  });
  await app.waitFor('id:rail-timeline', { timeout: 30000 });
  await app.keyboard.press('f6');
  await app.waitFor(BADGE, { timeout: 15000 });
  await quiet(app);
  return app;
}

test("a layer's effects are saved as a preset from its menu, and over the one of that name", async () => {
  const app = await started();
  await app.choose(BADGE, '存成预设…');
  await app.waitFor('id:preset-dialog', { timeout: 5000 });
  await app.press('id:preset-takes-effects');
  // a name no file of a preset can have is not saved
  await app.clear('id:preset-name');
  await app.type('id:preset-name', '霓虹');
  expect(app.accessibility('id:preset-done')?.disabled).toBe(true);
  await app.clear('id:preset-name');
  await app.type('id:preset-name', 'neon');
  await app.press('id:preset-done');
  await app.waitUntil(() => app.texts().some((t) => t.includes('presets/neon.layer.tsx')), { timeout: 5000 });
  expect(app.shows('id:preset-dialog')).toBe(false);
  expect(sent(app, 'save_preset')).toEqual([{ path: 'compositions/preset-shot.tsx', layer: 'badge', name: 'neon', effects: true, replace: false }]);

  await app.choose(BADGE, '存成预设…');
  await app.waitFor('id:preset-dialog', { timeout: 5000 });
  await app.clear('id:preset-name');
  await app.type('id:preset-name', 'neon');
  await app.waitFor('text:替换预设', { timeout: 5000 });
  await app.press('id:preset-done');
  await app.waitUntil(() => !app.shows('id:preset-dialog'), { timeout: 5000 });
  expect(sent(app, 'save_preset').at(-1)).toMatchObject({ effects: false, replace: true });
}, 90000);

test("a layer's nodes are exported as a preset's file from its menu, saving none in the project", async () => {
  const app = await started();
  await app.choose('id:tsx-layer-dot', '导出预设…');
  await app.waitFor('id:preset-dialog', { timeout: 5000 });
  // it has no effects to take alone
  expect(app.shows('id:preset-takes-effects')).toBe(false);
  await app.press('id:preset-done');
  await app.waitFor('id:export-success', { timeout: 15000 });
  expect(app.shows('id:preset-dialog')).toBe(false);
  expect(app.texts().some((t) => t.includes('.mogapkg'))).toBe(true);
  expect(sent(app, 'save_preset')).toEqual([]);
}, 90000);

test('the menu offers them while the file is read again', async () => {
  const app = await started();
  await app.keyboard.press('f7');
  await app.waitFor('text:read true: export-layer export-preset save-preset publish-layer', { timeout: 5000 });
}, 90000);

test('an export and a save waiting for an edit are not sent to the project the window goes to meanwhile', async () => {
  const app = await started();
  const asked = () => app.requests().filter((r) => /\/api\/ops\/(layer_dependencies|pack_layer|pack_preset|save_preset)$/.test(r.url));
  await app.keyboard.press('f9');
  await app.choose('id:tsx-layer-dot', '导出图层…');
  await app.choose('id:tsx-layer-dot', '存成预设…');
  await app.waitFor('id:preset-dialog', { timeout: 5000 });
  await app.press('id:preset-done');
  await app.waitUntil(() => app.accessibility('id:preset-done')?.disabled === true, { timeout: 5000 });
  expect(asked()).toEqual([]);
  await app.keyboard.press('f10');
  await app.waitUntil(() => app.requests().some((r) => r.url.endsWith('/p/another/api/ops/info')), { timeout: 5000 });
  await quiet(app);
  expect(asked()).toEqual([]);
}, 90000);

test('a layer edited a moment ago has its export in the menu, which takes the file with every edit in it', async () => {
  const app = await started();
  await app.keyboard.press('f8');
  const order = () => app.requests().flatMap((r) => /\/api\/ops\/(write_tsx_nodes|layer_dependencies|pack_layer)$/.exec(r.url)?.[1] ?? []);
  // sent, not answered: packing draws the layer's covers, which takes as long as the machine is busy
  await app.waitUntil(() => order().includes('pack_layer'), { timeout: 15000 });
  expect(order()).toEqual(['write_tsx_nodes', 'write_tsx_nodes', 'layer_dependencies', 'pack_layer']);
}, 90000);
