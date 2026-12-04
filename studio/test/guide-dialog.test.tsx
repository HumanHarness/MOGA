// The onboarding's pointer, lit place and caption stay over a dialog the pointer opens (新建合成): a dialog is a
// window layer of its own, so the guide draws inside it while one is open.
// Against `moga serve` on its default port with the demo project (scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`onboarding: the pointer stays over the new composition dialog (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.setup': 'done' },
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
    });
    await app.waitFor('id:launcher', { timeout: 20000 });
    await app.wait(2500);
    await app.waitFor('id:explore-open-sample', { timeout: 20000 });
    await app.press('id:explore-open-sample');
    await app.waitFor('id:guide-intro', { timeout: 20000 });
    await app.press('id:guide-start');
    // the pointer opens 新建合成 and types a name into it
    await app.waitFor('id:format-dialog', { timeout: 20000 });
    await app.waitUntil(() => (app.value('id:format-name') ?? '').length > 2, { timeout: 20000 });
    // the lit place is the dialog's name field, drawn in the dialog's layer
    const spot = app.layout('id:guide-spot')!;
    const name = app.layout('id:format-name')!;
    expect(spot.x < name.x && spot.y < name.y && spot.x + spot.width > name.x + name.width).toBe(true);
    expect(app.layout('id:guide-dock')?.hidden).toBe(false);
    await app.screenshot(out(`guide-dialog-${colorScheme}`));
  });
