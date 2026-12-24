// A value being typed in a picked clip's keyframe row while its row is read again (#2458): the field stays open with
// what was typed, and Enter writes it. Another device changes the row once the typing is on screen: the runner waits
// for out/studio-nsh/timeline-type-keep.png, then sets the title's label over the server's API, as
//   until [ -f out/studio-nsh/timeline-type-keep.png ]; do sleep 0.2; done; curl -X POST 127.0.0.1:8790/api/ops/set_layers \
//     -H 'content-type: application/json' -d '{"composition":"cut","elements":["v2/title"],"label":"red"}'
// Against a running `moga serve` on its default port with the seeded demo and its track composition
// (node scripts/studio-seed.ts --tracks): nsh test --target web test/timeline-type-keep.test.tsx
import { expect, open, test } from 'nsh/test';
import { openTimeline } from './open-timeline';

const ZH = JSON.stringify({ ui: 'zh-CN' });

test('a value being typed keeps its field while its row is read again, and Enter writes it', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1600,
    height: 1000,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await openTimeline(app, 'cut');
  // picked, its track opens its values
  await app.drag('id:timeline-clip-v2/title', { x: 0, y: 0 });
  await app.waitFor('id:timeline-open-v2', { timeout: 3000 });
  await app.press('id:timeline-open-v2');
  const field = 'id:timeline-key-value-v2/title-x';
  await app.waitFor(field, { timeout: 10000 });
  await app.press(field);
  await app.waitFor(`${field}-input`, { timeout: 3000 });
  for (let i = 0; i < 6; i++) await app.keyboard.press('backspace');
  await app.type(`${field}-input`, '700');
  await app.screenshot('../out/studio-nsh/timeline-type-keep.png');
  // the row read again with the other device's change
  await app.waitFor('id:timeline-clip-v2/title', { timeout: 3000 });
  await app.wait(3000);
  expect(app.shows(`${field}-input`)).toBe(true);
  await app.submit(`${field}-input`);
  await app.wait(2000);
  expect(app.texts().some((t) => /^700(\.0+)?$/.test(t))).toBe(true);
}, 120000);
