// A track's right-click menu on the web target (docs/decisions/timeline.md §7.12): add a track above, move it, delete
// a track that holds clips after asking; each is one undo. Pictures land in out/studio-nsh/timeline-track-menu-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `cut` it opens: nsh test --target web test/timeline-track-menu.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a track's menu: add, move and delete tracks (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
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
    const shown = () => ['v1', 'v2', 'v3', 'v4'].filter((id) => app.shows(`id:timeline-track-number-${id}`));
    const top = (id: string) => app.layout(`id:timeline-head-row-${id}`)!.y;
    expect(shown()).toEqual(['v1', 'v2', 'v3']);

    // a track added above track 3: a fourth, on top
    await app.rightClick('id:timeline-head-row-v3');
    await app.press('id:menu-timeline-add-above-v3');
    await app.waitFor('id:timeline-track-number-v4', { timeout: 5000 });
    expect(top('v4')).toBeLessThan(top('v3'));

    // track 2 (with the title on it) moved down under track 1
    await app.wait(600);
    await app.rightClick('id:timeline-head-row-v2');
    await app.press('id:menu-timeline-move-down-v2');
    await app.waitUntil(() => top('v2') > top('v1'), { timeout: 5000 });

    // track 1 (with the shots, now the second) deleted, after saying yes
    await app.wait(600);
    await app.rightClick('id:timeline-head-row-v1');
    await app.waitFor('id:menu-timeline-delete-v1', { timeout: 3000 });
    await app.press('id:menu-timeline-delete-v1');
    await app.waitFor('id:ask-first', { timeout: 3000 });
    expect(app.texts()).toContain('删除轨道 2？');
    expect(app.texts()).toContain('上面的 2 个片段会一起删掉。撤回可以恢复。');
    await app.wait(400);
    await app.screenshot(out(`timeline-track-menu-ask-${colorScheme}`));
    await app.press('id:ask-first-yes');
    await app.waitUntil(() => !app.shows('id:timeline-track-number-v1'), { timeout: 5000 });
    expect(app.texts().includes('shot-a')).toBe(false);
    await app.wait(800);
    await app.screenshot(out(`timeline-track-menu-${colorScheme}`));

    // three undos put it back as it was
    for (let k = 0; k < 3; k++) {
      await app.keyboard.press('mod+z');
      await app.wait(1200);
    }
    expect(shown()).toEqual(['v1', 'v2', 'v3']);
    expect(top('v2')).toBeLessThan(top('v1'));
  }, 120000);
