// Serve a throwaway project with engine/fixture/source/blur.tsx and tracks.tsx in compositions/.
// cd studio && nsh test --target web test/key-toggle.test.tsx
import { expect, open, test } from 'nsh/test';

test('a Text layer and a picked clip can start and end opacity keys at rest', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1600,
    height: 1500,
    network: 'live',
    storage: {
      'moga.server': process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790',
      'moga.ask-analytics': 'off',
      'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
      'moga.launcher': 'off',
    },
  });
  const load = async (name: string) => {
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', name);
    const id = 'id:palette-row-composition:' + name;
    await app.waitFor(id, { timeout: 10000 });
    await app.press(id);
  };
  const toggle = async (id: string) => {
    await app.waitFor(id, { timeout: 10000 });
    const dot = id.replace('key-toggle-', 'key-') + '-0';
    for (const selected of [true, false]) {
      await app.press(id);
      await app.waitUntil(() => app.shows(id) && app.shows(dot) === selected && app.accessibility(id)?.selected === selected, { timeout: 10000 });
    }
  };
  await app.waitFor('id:rail-chat', { timeout: 60000 });
  await load('blur');
  await app.waitFor('id:tsx-layer-word', { timeout: 20000 });
  if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
  await app.press('id:tsx-layer-word-properties');
  const key = 'id:tsx-value-word-opacity-key';
  await app.waitFor(key);
  expect(app.shows('id:tsx-value-word-weight-key')).toBe(false);
  for (const name of ['删掉这个关键帧', '在这里加关键帧']) {
    await app.press(key);
    await app.waitUntil(() => app.shows(key) && app.accessibility(key)?.name === name, { timeout: 10000 });
  }
  await app.keyboard.press('mod+z');
  await app.waitUntil(() => app.shows(key) && app.accessibility(key)?.name === '删掉这个关键帧', { timeout: 10000 });
  await app.keyboard.press('mod+z');
  await app.waitUntil(() => app.shows(key) && app.accessibility(key)?.name === '在这里加关键帧', { timeout: 10000 });
  await app.press('id:rail-timeline');
  await app.waitFor('id:timeline-open-word', { timeout: 10000 });
  await app.press('id:timeline-open-word');
  await toggle('id:timeline-key-toggle-word-opacity');
  expect(app.shows('id:timeline-key-toggle-word-weight')).toBe(false);
  await load('tracks');
  await app.waitFor('id:timeline-clip-main/shot-a', { timeout: 10000 });
  await app.drag('id:timeline-clip-main/shot-a', { x: 0, y: 0 });
  await app.waitFor('id:timeline-open-main');
  await app.press('id:timeline-open-main');
  await toggle('id:timeline-key-toggle-main/shot-a-opacity');
});
