// Holding a frame from the timeline on the web target (studio/features/timeline-clip-menu.ts, timeline-hold.tsx,
// docs/decisions/media.md#freeze): a video clip's right-click menu holds the frame at the playhead for 2 s; the clip is
// cut there, the held clip comes in hatched and marked 定格, and the rest of the clip comes on 2 s later.
// Against `moga serve --project <a project whose compositions/clip.tsx holds <Group id="clip@time" duration={8}><Video
// id="clip"> (8 s)>` on its default port: nsh test --target web test/clip-freeze.test.tsx. Pictures land in
// out/studio-nsh/clip-freeze-*.png.
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const CLIP = 'clip@time/clip';

for (const colorScheme of ['light', 'dark'] as const)
  test(`hold the frame at the playhead (${colorScheme})`, async () => {
    const app = await open('./clip-freeze-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.server': SERVER,
        'moga.ask-analytics': 'off',
        'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
        'moga.launcher': 'off',
      },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('f6');
    await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
    await app.press('id:rail-timeline');
    await app.waitFor(`id:timeline-clip-${CLIP}`, { timeout: 10000 });
    await app.keyboard.press('f7');
    await app.wait(500);
    await app.rightClick(`id:timeline-clip-${CLIP}`);
    await app.waitFor(`id:menu-clip-freeze-${CLIP}`, { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`clip-freeze-menu-${colorScheme}`));
    await app.press(`id:menu-clip-freeze-${CLIP}`);
    await app.waitFor('id:timeline-hold-clip-3@time/clip-3', { timeout: 5000 });
    const held = app.layout('id:timeline-clip-clip-3@time/clip-3')!;
    const rest = app.layout('id:timeline-clip-clip-2@time/clip-2')!;
    expect(rest.x).toBeGreaterThan(held.x + held.width - 2);
    await app.wait(800);
    await app.screenshot(out(`clip-freeze-${colorScheme}`));
    // undo: one clip again
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:timeline-hold-clip-3@time/clip-3'), { timeout: 5000 });
    await app.wait(1200);
  }, 120000);
