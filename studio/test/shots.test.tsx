// Light and dark pictures of the Studio on the web target, against a running `moga serve` on its default port
// with a project that has a chat, examples, notes and a template (see "Desktop app" in AGENTS.md).
// nsh test --target web test/shots.test.tsx
import { open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`studio ${colorScheme}`, async () => {
    const app = await open('../App.tsx', { width: 1440, height: 900, colorScheme, network: 'live' });
    await app.waitFor('id:messages', { timeout: 15000 });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.press('id:quote-moment');
    await app.wait(2500);
    await app.screenshot(out(`chat-${colorScheme}`));

    // a layer on the timeline, judged
    await app.press('id:part-action-cta');
    await app.press('id:mark-bad');
    await app.wait(400);
    await app.screenshot(out(`timeline-${colorScheme}`));

    // a comment on a stretch, opened
    await app.press('text:取消');
    await app.press('label:批注：标题停太久，最后半秒画面是死的，提前接下一个动作');
    await app.wait(1500);
    await app.screenshot(out(`comment-${colorScheme}`));

    await app.press('id:circle');
    await app.drag('id:circle-area', { x: 220, y: 120 });
    await app.wait(600);
    await app.screenshot(out(`circle-${colorScheme}`));

    await app.press('text:素材');
    await app.waitFor('id:library', { timeout: 10000 });
    await app.wait(1200);
    await app.screenshot(out(`library-${colorScheme}`));
  }, 90000);
}
