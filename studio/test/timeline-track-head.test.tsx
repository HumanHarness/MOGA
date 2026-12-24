// A track composition's track headers on the web target (docs/decisions/timeline.md §7.12, prototype E1): each shows
// its number, its name (pressed twice, renamed in place: set_track name) and five switches; a switch pressed is written
// at once (set_track) and one undo puts it back. Pictures land in out/studio-nsh/timeline-track-head-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `cut` it opens: nsh test --target web test/timeline-track-head.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a track's header: number, name and switches (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.timeline.columns': JSON.stringify({ off: true, solo: true, locked: true, muted: true, sync: true, depth: true, blur: true, parent: true }),
      },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'cut');
    await app.waitFor('id:palette-row-composition:cut', { timeout: 5000 });
    await app.press('id:palette-row-composition:cut');
    await app.waitFor('id:tab-tsx-compositions/cut.tsx', { timeout: 5000 });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-track-number-v1', { timeout: 10000 });
    // no type icon on a track: it holds anything
    expect(app.shows('id:timeline-type-v1')).toBe(false);
    for (const k of ['off', 'solo', 'locked', 'muted', 'sync']) expect(app.shows(`id:timeline-${k}-v2`)).toBe(true);

    const label = (id: string) => app.accessibility(`id:${id}`)?.label;
    // track 1 named in place, in any words: the name goes beside its id, which stays (docs/decisions/tsx-format.md#ids)
    await app.press('id:timeline-name-v1');
    await app.press('id:timeline-name-v1');
    await app.waitFor('id:timeline-rename-v1', { timeout: 3000 });
    await app.clear('id:timeline-rename-v1');
    await app.type('id:timeline-rename-v1', '主片 A');
    await app.submit('id:timeline-rename-v1');
    await app.waitUntil(() => app.texts().includes('主片 A'), { timeout: 5000 });

    // track 2 turned off, track 3 kept out of ripples: written at once
    expect(label('timeline-off-v2')).toBe('隐藏');
    await app.press('id:timeline-off-v2');
    await app.waitUntil(() => label('timeline-off-v2') === '显示', { timeout: 5000 });
    await app.press('id:timeline-sync-v3');
    await app.waitUntil(() => label('timeline-sync-v3') === '同步：波纹和插入会推动这条轨道', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`timeline-track-head-${colorScheme}`));

    // undo puts each back
    for (let k = 0; k < 3; k++) {
      await app.keyboard.press('mod+z');
      await app.wait(1200);
    }
    expect(label('timeline-off-v2')).toBe('隐藏');
    expect(label('timeline-sync-v3')).toBe('不同步：波纹和插入不推动这条轨道');
    expect(app.texts().includes('主片 A')).toBe(false);
  }, 120000);
