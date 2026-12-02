// Pictures of a panel popped out into its own window, light and dark: the project's window without it, and its own.
// A desktop's windows: nsh test --target linux (or macos) test/popout-shots.test.tsx; they land in out/studio-nsh/.
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a panel in its own window (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1280,
      height: 800,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:panel-chat', { timeout: 30000 });
    await app.press('id:rail-library');
    await app.waitFor('id:panel-library');
    await app.wait(800);
    await app.screenshot(out(`popout-before-${colorScheme}`));
    await app.rightClick('id:handle-library');
    await app.screenshot(out(`popout-menu-${colorScheme}`));
    await app.chooseMenuItem('在独立窗口中打开');
    await app.waitFor('id:window-library');
    await app.wait(1500);
    await app.screenshot(out(`popout-main-${colorScheme}`));
    await app.window('panel-library').screenshot(out(`popout-window-${colorScheme}`));
    await app.press('id:dock-library');
  }, 120000);
