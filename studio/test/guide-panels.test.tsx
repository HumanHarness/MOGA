// The onboarding's last task, the rail's panels: the pointer names them, drags the library's switch out to the right
// of the preview (it opens there), presses it (it flashes where it is) and points at Search, which finds what is in the
// library. Once the task is over the library goes away again.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`onboarding: the rail's panels (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      storage: {
        'moga.server': process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790',
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.setup': 'done',
        'moga.seen-version': '9.9.9',
      },
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
    });
    await app.waitFor('id:launcher', { timeout: 20000 });
    await app.waitFor('id:first-time-start', { timeout: 20000 });
    await app.press('id:first-time-start');
    await app.waitFor('id:guide-intro', { timeout: 20000 });
    await app.press('id:guide-start');
    await app.press('id:guide-step-panels');
    await app.waitFor('id:guide-step-panels >> text:认识左边的面板', { timeout: 10000 });
    expect(app.shows('id:panel-library')).toBe(false);
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('这里是各个面板：反馈、素材')), { timeout: 10000 });
    await app.screenshot(out(`guide-panels-1-${colorScheme}`));
    // dragged out, the library opens right of the preview
    await app.waitFor('id:panel-library', { timeout: 20000 });
    expect(app.layout('id:panel-library')!.x).toBeGreaterThan(app.layout('id:stage-frame')!.x);
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('点按钮会打开对应的面板')), { timeout: 15000 });
    await app.screenshot(out(`guide-panels-2-${colorScheme}`));
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('搜索（⌘K')), { timeout: 15000 });
    await app.screenshot(out(`guide-panels-3-${colorScheme}`));
    // over: the library the demo brought out is put away
    await app.waitFor('id:guide-finish', { timeout: 30000 });
    await app.waitUntil(() => !app.shows('id:panel-library'), { timeout: 5000 });
  }, 120000);
