// The Control Rail's library ring while a Hub bundle of three media files comes in: how far all of it has got, one
// ring from start to end. Light and dark, desktop and iPad sizes. Against `moga serve` with MOGA_HUB_URL at a local Hub
// (hub/local.ts serve) behind a proxy that sends package files and pieces at about 1 MB/s, with a bundle `city-kit` of
// three media files (5, 8 and 6 MB) published to it. Frames as fast as they are taken go to out/studio-nsh/rail-total/.
// nsh test --target web test/rail-total-shots.test.tsx (set scheme and ipad below for the other three)
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const scheme: 'light' | 'dark' = 'light';
const ipad = false;
const tag = `${ipad ? 'ipad' : 'desktop'}-${scheme}`;
const out = (name: string) => `../out/studio-nsh/rail-total/${tag}/${name}.png`;

test(`the library switch counts every download together (${tag})`, async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: ipad ? 1180 : 1440,
    height: ipad ? 820 : 900,
    colorScheme: scheme,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:rail-library', { timeout: 20000 });
  await app.press('id:rail-library');
  await app.waitFor('id:browser', { timeout: 10000 });
  if (!app.shows('id:scope-online')) {
    await app.press('id:library-filter');
    await app.waitFor('id:scope-online', { timeout: 5000 });
  }
  await app.press('id:scope-online');
  await app.keyboard.press('escape');
  await app.waitFor('id:online-import-city-kit', { timeout: 15000 });
  await app.press('id:online-import-city-kit');
  await app.waitFor('id:rail-progress-library', { timeout: 10000 });
  for (let i = 0; i < 80 && app.shows('id:rail-progress-library'); i++) {
    await app.screenshot(out(`f-${String(i).padStart(3, '0')}`));
    await app.wait(100);
  }
}, 120000);
