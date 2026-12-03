// A package downloading into the project from the library's 在线 section: the card's progress, then a dropped
// connection being retried, light and dark. Against `moga serve` whose MOGA_HUB_URL is a slow, flaky front for
// `pnpm hub:local` (the first request for a package is cut halfway, the second answered 503 with Retry-After).
// nsh test --target web test/download-shots.test.tsx
import { expect, open, test } from 'nsh/test';
import { pickFilter } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const PACKAGES = { light: '@moga/stat-tile', dark: '@moga/stagger-list' };
type App = Awaited<ReturnType<typeof open>>;
/** Waits until some text on screen holds part. */
async function until(app: App, part: string, timeout: number) {
  for (const end = Date.now() + timeout; Date.now() < end; await app.wait(100)) if (app.texts().some((t) => t.includes(part))) return;
  throw new Error(`no text with "${part}" in ${timeout} ms: ${JSON.stringify(app.texts())}`);
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`download progress ${colorScheme}`, async () => {
    const name = PACKAGES[colorScheme];
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-library');
    await app.waitFor('id:library-filter');
    await pickFilter(app, 'scope-online');
    await app.waitFor(`id:online-import-${name}`, { timeout: 15000 });
    await app.press(`id:online-import-${name}`);
    await app.waitFor(`id:online-progress-${name}`);
    await until(app, 'KB · ', 10000);
    await app.wait(1500);
    await app.screenshot(out(`download-progress-${colorScheme}`));
    await until(app, '重连中', 20000);
    await app.wait(800);
    await app.screenshot(out(`download-retrying-${colorScheme}`));
    await until(app, '已导入', 40000);
    expect(app.texts().join(' ')).toContain('已导入');
  });
