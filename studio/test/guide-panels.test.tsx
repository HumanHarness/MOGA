// The onboarding's first task, the rail's panels: the pointer names them, drags the library's switch out to the right
// of the preview (it opens there), presses it (it flashes where it is) and points at its header, where it closes. Once
// the task is over the library goes away again.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`onboarding: the rail's panels (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.setup': 'done', 'moga.seen-version': '9.9.9' },
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
    });
    await app.waitFor('id:launcher', { timeout: 20000 });
    await app.waitFor('id:explore-open-sample', { timeout: 20000 });
    await app.press('id:explore-open-sample');
    await app.waitFor('id:guide-intro', { timeout: 20000 });
    await app.press('id:guide-start');
    await app.waitFor('id:guide-step-panels >> text:认识左边的面板', { timeout: 10000 });
    expect(app.shows('id:panel-library')).toBe(false);
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('这里是各个面板：对话、素材')), { timeout: 10000 });
    await app.screenshot(out(`guide-panels-1-${colorScheme}`));
    // dragged out, the library opens right of the preview
    await app.waitFor('id:panel-library', { timeout: 20000 });
    expect(app.layout('id:panel-library')!.x).toBeGreaterThan(app.layout('id:stage-frame')!.x);
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('点按钮会打开对应的面板')), { timeout: 15000 });
    await app.screenshot(out(`guide-panels-2-${colorScheme}`));
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('要关闭面板')), { timeout: 15000 });
    await app.screenshot(out(`guide-panels-3-${colorScheme}`));
    // on to the next task: the library the demo brought out is put away
    await app.waitFor('id:guide-step-composition', { timeout: 30000 });
    await app.waitUntil(() => !app.shows('id:panel-library'), { timeout: 5000 });
  }, 120000);
