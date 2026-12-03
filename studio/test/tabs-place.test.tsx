// The open tabs sit in the timeline's header while the timeline is shown (with the preview or alone), and in the
// preview's when the timeline is put away.
import { expect, open, test } from 'nsh/test';
import { closePanel } from './place';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

type App = Awaited<ReturnType<typeof open>>;
/** Whether the tab strip is inside the box of `sel`. */
const stripIn = (app: App, sel: string) => {
  const s = app.layout('id:tab-strip')!;
  const b = app.layout(sel)!;
  return s.y >= b.y && s.y + s.height <= b.y + b.height;
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`tabs follow the timeline (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    // in a headless browser the page's first click only wakes it: spend it on the conversation's switch (it shows, so a
    // press that lands only flashes it)
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    // a second tab beside the composition
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'ctaButton');
    await app.press('id:palette-row-asset:ctaButton');
    await app.waitFor('id:tab-asset-ctaButton', { timeout: 10000 });
    await app.wait(1500);

    // the preview over the timeline: the tabs are in the timeline's header
    expect(stripIn(app, 'id:timeline')).toBe(true);
    await app.screenshot(out(`tabs-both-${colorScheme}`));

    // the timeline put away: they move up into the preview's
    await closePanel(app, 'timeline');
    await app.wait(500);
    expect(app.shows('id:timeline')).toBe(false);
    expect(app.layout('id:tab-strip')!.y).toBeLessThan(app.layout('id:stage-frame')!.y);
    await app.screenshot(out(`tabs-preview-only-${colorScheme}`));

    // the timeline alone: they are in its header
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline');
    await closePanel(app, 'preview');
    await app.wait(500);
    expect(app.shows('id:stage')).toBe(false);
    expect(stripIn(app, 'id:timeline')).toBe(true);
    await app.screenshot(out(`tabs-timeline-only-${colorScheme}`));
    await app.press('id:rail-preview');
  });
