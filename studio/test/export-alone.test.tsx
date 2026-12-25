// One clip of a film exported by itself: picked on the timeline, the Exports panel offers it, and the dialog opens on
// that clip alone with its background left out, its name one a file can have, ready to export; MP4 keeps no
// transparency, so picking it turns that off. nsh test test/export-alone.test.tsx, on `node scripts/studio-ui.ts`'s demo
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
// under the format: said while the export leaves the background out
const NOTE = '不画合成的背景';

for (const theme of THEMES) {
  test(`one clip of a film by itself ${theme}`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme: theme, storage: { 'moga.settings': ZH } });
    const shot = (name: string) => app.screenshot(`../out/studio-nsh/export-alone-${name}-${theme}.png`);
    await app.waitFor('id:rail-timeline', { timeout: 30000 });
    await app.film('street');
    await app.staged({ timeout: 30000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-v1/street', { timeout: 10000 });
    await app.drag('id:timeline-clip-v1/street', { x: 0, y: 0 });
    await app.press('id:rail-exports');
    await app.waitFor('id:export-offer-layer', { timeout: 10000 });
    await shot('offer');
    await app.press('id:export-offer-layer');
    await app.waitFor('id:export-dialog', { timeout: 5000 });
    const clear = () => app.texts().some((x) => x.includes(NOTE));
    expect(clear()).toBe(true);
    expect(app.enabled('id:export-start')).toBe(true);
    await shot('dialog');
    await app.press('id:export-format-mp4');
    await app.waitUntil(() => !clear(), { timeout: 3000 });
  }, 120000);
}
