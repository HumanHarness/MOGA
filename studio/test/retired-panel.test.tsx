// A layout saved while the sample project still had its 参考 plugin panel (id "marks") still opens: the panel is gone,
// and so is its place, so no empty place is left between the conversation and the preview.
// nsh test --target web test/retired-panel.test.tsx, against moga serve on 8790.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const stack = (id: string, ...tabs: string[]) => ({ t: 'stack', id, tabs });
const saved = {
  layout: { t: 'split', id: 'root', axis: 'row', kids: [stack('a', 'chat', 'marks'), stack('b', 'marks'), stack('c', 'preview')] },
  fronts: { a: 'marks' },
  sizes: { root: [1, 1, 2] },
  homes: { library: { near: 'marks', where: 'tab' } },
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`a saved layout naming the removed 参考 panel still opens (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': JSON.stringify(saved) },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.wait(2500);
    await app.screenshot(`../out/studio-nsh/retired-panel-${colorScheme}.png`);
    expect(app.shows('id:panel-chat')).toBe(true);
    expect(app.shows('id:plugin-marks')).toBe(false);
    expect(app.shows('id:rail-marks')).toBe(false);
    // the conversation and the preview meet: the panel's place went with it
    const chat = app.layout('id:panel-chat')!;
    expect(app.layout('id:stage')!.x - (chat.x + chat.width)).toBeLessThan(40);
  }, 60000);

// A layout saved while the projects panel still was (id "projects") kept its place under the Marketplace: closing the
// Marketplace left that column standing, blank, and the preview did not take its room. The place goes with the panel.
const withProjects = {
  layout: {
    t: 'split',
    id: 'root',
    axis: 'row',
    kids: [{ t: 'split', id: 'left', axis: 'col', kids: [stack('m', 'market'), stack('p', 'projects')] }, stack('c', 'preview')],
  },
  sizes: { root: [1, 2], left: [3, 1] },
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`closing the panel over the removed projects panel's place leaves no blank column (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': JSON.stringify(withProjects) },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.waitFor('id:panel-market', { timeout: 10000 });
    await app.wait(1500);
    // the Marketplace has the whole column: nothing under it
    const market = app.layout('id:panel-market')!;
    expect(market.height).toBeGreaterThan(900 - 80);
    await app.rightClick('id:handle-market');
    await app.press('id:close-market');
    await app.wait(800);
    expect(app.shows('id:panel-market')).toBe(false);
    await app.screenshot(`../out/studio-nsh/retired-projects-closed-${colorScheme}.png`);
    // the preview takes the room right of the rail
    expect(app.layout('id:stage')!.x - market.x).toBeLessThan(80);
  }, 60000);
