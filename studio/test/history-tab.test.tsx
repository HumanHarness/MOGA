// One compare tab at most, as an editor's preview tab: a change opened from the history (a step, or a "写入合成" row) or
// from the chat takes the place of the compare tab already open, in the same spot and in front, instead of piling up a
// tab per change. Opening the one already open just comes back to it; composition and asset tabs are left alone.
// nsh test --target web test/history-tab.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
// two of the demo's steps in the history
const A = '换成实拍素材、纹理和光效，镜头慢推';
const B = '结尾 logo 放大到 260，看得清';
const tab = (title: string) => `label:改动对比 ${title}`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`changes open in one compare tab (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.wait(2000);
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.waitFor('id:history', { timeout: 10000 });

    await app.press(`id:history >> text:${A}`);
    await app.waitFor(tab(A), { timeout: 10000 });
    await app.wait(1500);
    // right after the composition's tab
    const at = app.layout(tab(A))!.y;
    expect(at).toBeGreaterThan(app.layout('id:tab-composition-teaser')!.y);

    // another step: in the same tab, in the same spot, in front
    await app.press(`id:history >> text:${B}`);
    await app.waitFor(tab(B), { timeout: 10000 });
    await app.wait(1500);
    expect(app.shows(tab(A))).toBe(false);
    expect(app.layout(tab(B))!.y).toBe(at);
    expect(app.shows('id:tab-composition-teaser')).toBe(true);
    await app.screenshot(out(`history-tab-${colorScheme}`));

    // the same step again: nothing new
    await app.press(`id:history >> text:${B}`);
    await app.wait(800);
    expect(app.layout(tab(B))!.y).toBe(at);

    // from the chat: the same one tab
    await app.press('id:rail-chat');
    await app.waitFor('id:tool-call-change', { timeout: 10000 });
    await app.press('id:tool-call-change >> nth=0');
    await app.waitFor('id:stage-before', { timeout: 10000 });
    await app.wait(1000);
    expect(app.shows(tab(B))).toBe(false);
    expect(app.shows(tab(A))).toBe(false);

    // closed, it is gone; the next change opens one again
    await app.rightClick(`id:tab-handle-composition-teaser`);
    await app.press('text:关闭其他标签页');
    await app.wait(500);
    expect(app.shows('id:stage-before')).toBe(false);
  }, 90000);
