// Media a project opened from the web still lacks (media-state.ts): the preview of a composition that uses them says
// how far they have got and draws them once they are in; a file still coming opens from its placeholder in the library
// and shows its own progress, then the file. Light and dark, 简体中文. Against `moga serve` on a project opened with
// open_pack url (examples/sample packed) from a slow server, so its three large media take a minute to come.
// nsh test --target web test/media-state-shots.test.tsx
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const scheme: 'light' | 'dark' = 'dark';
const out = (name: string) => `../out/studio-nsh/media-state/${name}-${scheme}.png`;

test(`media still coming, in the preview and the library (${scheme})`, async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: scheme,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'grid', 'moga.timeline.open': '*' },
  });
  await app.waitFor('id:stage', { timeout: 20000 });
  await app.press('id:rail-library');
  await app.waitFor('id:importing-studio-take.webm', { timeout: 15000 });
  // a file still coming opens from its placeholder: its own progress
  await app.press('id:importing-studio-take.webm');
  await app.waitFor('id:media-wait', { timeout: 10000 });
  await app.wait(1500);
  await app.screenshot(out('2-file-waits'));
  // the composition plays a song still coming: the preview says so, with how far it has got
  await app.press('id:open-composition-promo');
  await app.waitFor('id:media-note', { timeout: 15000 });
  await app.wait(2500);
  await app.screenshot(out('1-composition-waits'));
  // once it is in, its tab plays it
  await app.press('id:tab-handle-reference-media/studio-take.webm');
  await app.waitFor('id:stage-ready', { timeout: 150000 });
  await app.wait(1500);
  await app.screenshot(out('3-file-in'));
  // and the composition draws what it waited on: the note is gone
  await app.press('id:tab-handle-composition-promo');
  await app.waitUntil(() => !app.shows('id:media-note'), { timeout: 150000 });
  await app.wait(2000);
  await app.screenshot(out('4-composition-in'));
}, 400000);
