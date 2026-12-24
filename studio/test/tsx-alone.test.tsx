// One element of a composition in TSX opened by a double press (features/alone.ts, formal/look-alone), on the web
// target: a tab of the same file which lists that element alone, falls back to the composition when it is deleted and
// shows it alone again after the undo; then the same steps in any order, by seed. Pictures land in
// out/studio-nsh/tsx-alone-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>`
// on its default port: nsh test --target web test/tsx-alone.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const LAYERS = ['badge', 'title', 'dots'];
const COMP = 'id:tab-handle-tsx-compositions/layers.tsx';

async function start(colorScheme: 'light' | 'dark') {
  const app = await open('./tsx-alone-entry.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme,
    network: 'live',
    storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ width: 300 }) },
  });
  await app.waitFor('id:rail-chat', { timeout: 60000 });
  await app.keyboard.press('f6');
  await app.waitFor('id:tsx-layer-dots', { timeout: 20000 });
  const listed = () => LAYERS.filter((id) => app.shows(`id:tsx-layer-${id}`)).join();
  const alone = async (id: string) => {
    // a press here is over once the app is quiet, which a slow machine takes longer to be than a double press lasts
    await app.keyboard.press('f8');
    await app.press(`id:tsx-layer-${id}`);
    await app.press(`id:tsx-layer-${id}`);
    await app.keyboard.press('f8');
    await app.waitFor(`${COMP}#${id}`);
  };
  return { app, listed, alone };
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`a double press opens one element of a composition in TSX (${colorScheme})`, async () => {
    const { app, listed, alone } = await start(colorScheme);
    await app.waitFor('id:stage-ready', { timeout: 60000 });
    await app.wait(1500);
    expect(app.texts().some((t) => t.startsWith('title ·'))).toBe(true);
    await app.screenshot(`../out/studio-nsh/tsx-alone-before-${colorScheme}.png`);
    await alone('badge');
    await app.waitUntil(() => listed() === 'badge');
    expect(app.shows('id:tsx-node-ring')).toBe(true);
    // the badge's nodes keep their values to set
    await app.press('id:tsx-node-bar');
    await app.waitFor('id:tsx-value-bar-radius-field');
    // the title's keyframes are not on the play bar of the badge's tab
    expect(app.texts().some((t) => t.startsWith('title ·'))).toBe(false);
    expect(app.shows('id:key-chip-all')).toBe(false);
    await app.wait(1500);
    await app.screenshot(`../out/studio-nsh/tsx-alone-${colorScheme}.png`);
    // a second one has a tab of its own, and the composition's is still there
    await app.press(COMP);
    await app.waitUntil(() => listed() === LAYERS.join());
    await alone('title');
    await app.waitUntil(() => listed() === 'title');
    expect(app.shows(`${COMP}#badge`)).toBe(true);
  }, 90000);

test('one element alone, monkey', async () => {
  const { app, listed, alone } = await start('light');
  let random = Number(process.env.SEED ?? 1) | 1;
  const roll = (n: number) => {
    random ^= random << 13;
    random ^= random >>> 17;
    random ^= random << 5;
    return (random >>> 0) % n;
  };
  // '' is the composition's tab; one element may be gone at a time
  let tab = '',
    gone = '';
  const did: string[] = [];
  for (let step = 0; step < 40; step++) {
    const here = LAYERS.filter((id) => id !== gone);
    const what = roll(4);
    if (what === 0) {
      await app.press(COMP);
      tab = '';
      did.push('composition');
    } else if (what === 1) {
      await app.press(COMP);
      await app.waitUntil(() => listed() === here.join());
      tab = here[roll(here.length)];
      await alone(tab);
      did.push('open ' + tab);
    } else if (what === 2 && !gone && tab) {
      await app.keyboard.press('f9');
      gone = tab;
      did.push('delete ' + gone);
    } else if (what === 3 && gone) {
      await app.keyboard.press('f10');
      did.push('undo ' + gone);
      gone = '';
    }
    const have = LAYERS.filter((id) => id !== gone);
    const want = tab && tab !== gone ? tab : have.join();
    await app
      .waitUntil(() => listed() === want, { timeout: 8000 })
      .catch(() => {
        throw new Error(`after ${did.join(', ')}: lists ${listed()}, not ${want}`);
      });
  }
  if (gone) await app.keyboard.press('f10');
  await app.wait(1500);
}, 180000);
