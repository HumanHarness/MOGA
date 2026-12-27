// An error stays at the bottom of the window until it is closed, with the error to copy and the log to download. Serve any
// project on the default port from a MOGA home with no project folder in Settings: copying the project to one fails.
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of THEMES)
  test(`an error stays until it is closed, with copy and download (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      locale: 'zh-CN',
      storage: { 'moga.settings': ZH, 'moga.library-view': 'list' },
      clock: {},
    });
    await app.staged({ timeout: 20000 });
    // held still from here on: a clock that runs draws every frame of every wait, and the limits are real time
    await app.clock!.pause();
    await app.press('id:rail-library');
    await app.press('id:project-menu');
    await app.press('label:把整个工程复制一份到工程文件夹');
    await app.waitFor('id:error-notice', { timeout: 10000 });
    // a notice would be gone by now
    await app.clock!.fastForward(4000);
    expect(app.shows('id:error-notice')).toBe(true);
    await app.screenshot(out(`error-notice-${colorScheme}`));
    // a button says it is done for 2 s, and a press may take that long to settle while the preview loads: the clock stands
    // the error to paste into a report: what was said, the error's own words and its reference
    await app.press('id:error-notice-copy');
    await app.waitFor('id:error-notice-copy >> text:已复制', { timeout: 3000 });
    const report = app.clipboard() ?? '';
    const ref = app.texts().find((t) => /^E-[0-9A-F]{4}$/.test(t)) ?? '???';
    expect(report.includes(`ref: ${ref}`)).toBe(true);
    expect(report.includes('add a folder to index')).toBe(true);
    await app.screenshot(out(`error-notice-copied-${colorScheme}`));
    // the log of that error, saved as a download
    await app.press('id:error-notice-download');
    await app.waitFor('id:error-notice-download >> text:已保存', { timeout: 10000 });
    await app.clock!.resume();
    await app.press('id:error-notice-close');
    await app.wait(600);
    expect(app.shows('id:error-notice')).toBe(false);
  });
