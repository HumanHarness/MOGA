// Every kind of element shown alone (features/alone.ts, alone-header.tsx, alone-sound.tsx; docs/decisions/
// studio.md#only-compositions-open), on the web target: its tab says whether the picture is the element's or the whole
// composition's, a sound shows its waveform, and a composition placed here opens as it is placed, its source by an icon
// button on its tab's row or the tab's menu. Then the same in any order, by seed. Pictures land in out/studio-nsh/tsx-kinds-*.png.
// Against `moga serve --project <a copy of engine/fixture/projects/kinds>` on its default port, its clip made first (Git
// keeps no .mp4): ffmpeg -f lavfi -i testsrc=size=320x180:rate=30:duration=6 -f lavfi -i sine=duration=6
// -pix_fmt yuv420p <the copy>/media/clip.mp4
// nsh test --target web test/tsx-kinds.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const WHOLE = ['rhythm', 'warm', 'main'];
const ONLY = ['cover', 'closeup', 'music', 'meter', 'nameplate', 'intro-02', 'title'];
const COMP = 'id:tab-handle-tsx-compositions/kinds.tsx';
const SOURCE = 'id:tab-handle-tsx-compositions/intro.tsx';

async function start(colorScheme: 'light' | 'dark') {
  const app = await open('./tsx-kinds-entry.tsx', {
    locale: 'zh-CN',
    width: 1100,
    height: 760,
    colorScheme,
    network: 'live',
    storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ width: 300 }) },
  });
  await app.waitFor('id:rail-chat', { timeout: 60000 });
  await app.keyboard.press('f2');
  await app.keyboard.press('f6');
  await app.waitFor('id:tsx-layer-cover', { timeout: 20000 });
  const alone = async (id: string) => {
    await app.press(COMP);
    await app.waitFor(`id:tsx-layer-${ONLY[0]}`);
    await app.waitUntil(() => !app.shows('id:alone-header'));
    expect([...ONLY, ...WHOLE].some((x) => app.shows(`id:tsx-properties-${x}`))).toBe(false);
    await app.keyboard.press('f8');
    await app.press(`id:tsx-layer-${id}`);
    await app.press(`id:tsx-layer-${id}`);
    await app.keyboard.press('f8');
    await app.waitFor(`${COMP}#${id}`);
    await app.waitFor(WHOLE.includes(id) ? 'id:alone-whole' : 'id:alone-only', { timeout: 8000 });
    expect(app.shows('id:alone-source')).toBe(id === 'intro-02');
    // its values are open here and leave the composition's rows closed
    expect(app.shows(`id:tsx-properties-${id}`)).toBe(true);
  };
  return { app, alone };
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`a sound, a placed composition and a grade alone (${colorScheme})`, async () => {
    const { app, alone } = await start(colorScheme);
    await app.waitFor('id:stage-ready', { timeout: 60000 });
    await alone('music');
    await app.waitFor('id:alone-wave', { timeout: 20000 });
    await app.wait(1500);
    await app.screenshot(`../out/studio-nsh/tsx-kinds-sound-${colorScheme}.png`);
    await alone('warm');
    expect(app.shows('id:alone-sound')).toBe(false);
    // the clip starts here: its first frame is decoded without a GPU on CI
    await app.wait(10000);
    await app.screenshot(`../out/studio-nsh/tsx-kinds-grade-${colorScheme}.png`);
    await alone('intro-02');
    await app.wait(1500);
    await app.screenshot(`../out/studio-nsh/tsx-kinds-placed-${colorScheme}.png`);
    // the button is on the tab's own row, between its name and its ×
    const [row, button, close] = [`id:tab-tsx-compositions/kinds.tsx#intro-02`, 'id:alone-source', `id:close-tsx-compositions/kinds.tsx#intro-02`].map((id) =>
      app.layout(id)!,
    );
    expect(button!.y >= row!.y && button!.y + button!.height <= row!.y + row!.height).toBe(true);
    expect(button!.x + button!.width <= close!.x).toBe(true);
    // the tab's menu opens it too
    await app.rightClick(`${COMP}#intro-02`);
    await app.press('id:open-source');
    await app.waitFor('id:tsx-layer-planet');
    await app.press(`${COMP}#intro-02`);
    await app.press('id:alone-source');
    await app.waitFor('id:tsx-layer-planet');
    expect(app.shows('id:alone-header')).toBe(false);
    await app.wait(1500);
    await app.screenshot(`../out/studio-nsh/tsx-kinds-source-${colorScheme}.png`);
  }, 120000);

test('every kind alone, monkey', async () => {
  const { app, alone } = await start('light');
  let random = Number(process.env.SEED ?? 1) | 1;
  const roll = (n: number) => {
    random ^= random << 13;
    random ^= random >>> 17;
    random ^= random << 5;
    return (random >>> 0) % n;
  };
  const kinds = [...ONLY, ...WHOLE];
  const did: string[] = [];
  let tab = '';
  try {
    for (let step = 0; step < 24; step++) {
      if (tab === 'intro-02' && roll(2)) {
        await app.press('id:alone-source');
        await app.waitFor('id:tsx-layer-planet');
        did.push('source');
        // back on its tab, the placement is shown alone again
        await app.press(`${COMP}#intro-02`);
        await app.waitFor('id:alone-source');
        expect(app.shows('id:tsx-layer-planet')).toBe(false);
        await app.press(SOURCE);
        await app.waitFor('id:tsx-layer-planet');
        tab = '';
      } else {
        // each kind once, then any
        tab = step < kinds.length ? kinds[step]! : kinds[roll(kinds.length)]!;
        did.push(tab);
        await alone(tab);
      }
    }
  } catch (e) {
    throw new Error(`after ${did.join(', ')}: ${e}`);
  }
}, 300000);
