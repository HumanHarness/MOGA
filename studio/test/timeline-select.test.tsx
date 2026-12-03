// Picking on the timeline, seen on the preview: a brush across tracks picks every element it touches (only touching
// it, not covering it), the preview outlines each picked element where it is drawn, and the outlines follow the
// elements as the playhead moves and are gone while an element is off screen.
// nsh test --target web test/timeline-select.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a brush picks what it touches and the preview outlines follow them (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // from inside kicker's block up to the subtitle row, a short stretch: it only grazes headline and sub
    const kicker = app.layout('id:part-intro-kicker')!;
    const sub = app.layout('id:part-intro-sub')!;
    await app.drag('id:part-intro-kicker', { x: 40, y: sub.y - kicker.y });
    // bring the intro's rows (title, subtitle, kicker) into the picture
    await app.scroll('id:tracks', 600);
    await app.wait(800);
    await app.screenshot(out(`timeline-brush-${colorScheme}`));
    await app.waitUntil(() => ['kicker', 'headline', 'sub'].every((l) => app.shows(`id:part-intro-${l} >> id:picked`)), { timeout: 5000 });
    // the brush did not reach the cards' rows or their scene
    expect(app.shows('id:part-team-card2 >> id:picked')).toBe(false);
    await app.waitUntil(() => ['kicker', 'headline', 'sub'].every((l) => app.shows(`id:picked-box-${l}`)), { timeout: 5000 });
    // later in the scene: the outlines are drawn where the elements are now
    await app.clear('id:clock');
    await app.type('id:clock', '0.1');
    await app.submit('id:clock');
    await app.wait(600);
    const early = app.layout('id:picked-box-headline');
    await app.clear('id:clock');
    await app.type('id:clock', '2.2');
    await app.submit('id:clock');
    await app.wait(600);
    const late = app.layout('id:picked-box-headline');
    expect(!!early && !!late).toBe(true);
    // the headline grows through the scene: its outline grows with it
    expect(late!.width > early!.width).toBe(true);
    await app.screenshot(out(`timeline-follow-${colorScheme}`));
    // the next scene: none of them is on screen, so no outline
    await app.clear('id:clock');
    await app.type('id:clock', '4');
    await app.submit('id:clock');
    await app.waitUntil(() => !app.shows('id:picked-box-headline') && !app.shows('id:picked-box-kicker'), { timeout: 5000 });
    await app.screenshot(out(`timeline-offscreen-${colorScheme}`));
  }, 90000);
