// A guide's pointer, lit place and caption stay over a dialog its demo opens (Exports' 导出视频): a dialog is a window
// layer of its own, so the guide draws inside it while one is open.
// Against `moga serve` on its default port with the demo project (scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a guide stays over the dialog its demo opens (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      storage: {
        'moga.server': process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790',
        'moga.ask-analytics': 'off',
        'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
        'moga.launcher': 'off',
      },
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    if (!app.count('id:handle-exports')) await app.press('id:rail-exports');
    await app.rightClick('id:handle-exports');
    await app.waitFor('id:panel-guide-exports', { timeout: 3000 });
    await app.press('id:panel-guide-exports');
    // the pointer opens the export dialog and points at what is in it
    await app.waitFor('id:export-dialog', { timeout: 20000 });
    // the lit place is inside the dialog, drawn in the dialog's layer
    await app.waitUntil(
      () => {
        const s = app.layout('id:guide-spot');
        const d = app.layout('id:export-dialog');
        return !!s && !!d && s.x >= d.x - 8 && s.y >= d.y - 8 && s.x + s.width <= d.x + d.width + 8 && s.y + s.height <= d.y + d.height + 8;
      },
      { timeout: 20000 },
    );
    expect(app.layout('id:guide-dock')?.hidden).toBe(false);
    await app.wait(900);
    await app.screenshot(out(`guide-dialog-${colorScheme}`));
  }, 90000);
