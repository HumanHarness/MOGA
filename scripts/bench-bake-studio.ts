// Baking in the Studio, end to end (studio/features/bake-preview.ts): `moga serve` on a copy of the sample, the Studio
// opened in a browser, MOGA 宣传片 shown at 42 s and left alone. Prints which seconds were baked in what order and when
// (outward from the playhead, the ones that played too slowly first), then plays from 42 s for 5 s and counts the
// animation frames that showed a baked picture. The stage plays baked seconds only where the browser decodes video in
// hardware (runtime/footage.ts): a machine without a GPU bakes, then plays live.
//   pnpm studio:web && node scripts/bench-bake-studio.ts [--browser chromium|webkit] [--wait 120] [--headed] [--log]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium, webkit } from 'playwright';
import { createContext } from '../ops/context.ts';
import { bakeSegmentKeyer } from '../core/bake-key.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1]! : d;
};
const T0 = Date.now();
const browser = arg('--browser', 'chromium');
const WAIT = Number(arg('--wait', '120'));
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bake-studio-')));
fs.cpSync(path.join(REPO, 'examples/sample'), dir, {
  recursive: true,
  filter: (s) => !s.includes(`${path.sep}out`),
});
const srv = spawn('node', [path.join(REPO, 'cli/moga.ts'), 'serve', '--port', '8799'], {
  cwd: dir,
  stdio: ['ignore', 'pipe', 'inherit'],
  detached: true,
});
const stopServer = () => {
  try {
    process.kill(-srv.pid!, 'SIGKILL');
  } catch {
    /* gone */
  }
};
process.on('exit', stopServer);
await new Promise((r) => srv.stdout.on('data', (d) => String(d).includes('MOGA →') && r(null)));
const b = await (browser === 'webkit' ? webkit : chromium).launch({
  headless: !process.argv.includes('--headed'),
});
const page = await (
  await b.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
  })
).newPage();
try {
  if (process.argv.includes('--log')) page.on('console', (m) => console.log(((Date.now() - T0) / 1000).toFixed(1), m.text().slice(0, 200)));
  await page.goto('http://127.0.0.1:8799/');
  await page.waitForTimeout(6000);
  await page
    .getByText('不用了', { exact: true })
    .first()
    .click({ timeout: 3000 })
    .catch(() => {});
  // the start screen lists the project by its folder, cut short before its last part when long: matched by its start
  await page.getByText(dir.slice(0, 40)).first().click();
  await page.locator('[data-testid="stage-ready"]').waitFor({ state: 'attached', timeout: 60000 });
  for (let i = 0; i < 6; i++) {
    const x = page.getByText(/^(下一步|开始|完成|跳过|知道了|好的|开始使用|不用了)$/).first();
    if (!(await x.isVisible().catch(() => false))) break;
    await x.click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(800);
  }
  await page.keyboard.press('Escape');
  await page.getByText('素材', { exact: true }).first().click();
  await page
    .getByPlaceholder(/名字、标签/)
    .first()
    .fill('宣传片');
  await page.keyboard.press('Enter');
  await page.getByLabel('打开合成 MOGA 宣传片', { exact: true }).nth(1).click({ timeout: 15000 });
  await page.waitForTimeout(3000);
  const time = page.getByLabel('跳到时间（秒或 分:秒）').first();
  await time.fill('42');
  await page.keyboard.press('Enter');
  await page.mouse.move(5, 5);

  // which second each file is, in either theme
  const c = createContext(dir).project.compiled({ composition: 'moga-promo' });
  const name = new Map<string, string>();
  for (const theme of ['light', 'dark']) {
    const key = bakeSegmentKeyer(c, theme);
    for (let s = 0; s * c.meta.fps < c.frames; s++) name.set(key(s), `${s}${theme === 'dark' ? 'd' : ''}`);
  }
  const t0 = Date.now();
  const order: string[] = [];
  const seen = new Set<string>();
  const baked = path.join(dir, 'out/baked');
  while (Date.now() - t0 < WAIT * 1000) {
    await page.waitForTimeout(1000);
    for (const f of fs.existsSync(baked) ? fs.readdirSync(baked) : [])
      if (f.endsWith('.mp4') && !seen.has(f)) {
        seen.add(f);
        order.push(`${name.get(f.slice(0, -4)) ?? '?'}@${Math.round((Date.now() - t0) / 1000)}s`);
      }
  }
  console.log(`baked in ${WAIT} s (second@when): ${order.join(' ')}`);

  await time.fill('42');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  const stage = page
    .frames()
    .filter((f) => f.url() === 'about:srcdoc')
    .at(-1)!;
  await stage.evaluate(() => {
    const w = window as any;
    w.n = 0;
    w.bk = 0;
    const tick = () => {
      w.n++;
      const cv = document.querySelector<HTMLCanvasElement>('canvas.baked');
      if (cv && cv.style.display !== 'none') w.bk++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.getByLabel('播放', { exact: true }).first().click();
  await page.waitForTimeout(5000);
  const r = await stage.evaluate(() => ({
    frames: (window as any).n as number,
    baked: (window as any).bk as number,
  }));
  console.log(`playing 42–47 s: ${(r.frames / 5).toFixed(1)} fps, ${Math.round((r.baked / Math.max(1, r.frames)) * 100)}% of them baked`);
} finally {
  await b.close();
  stopServer();
  fs.rmSync(dir, { recursive: true, force: true });
}
// the server's output pipe would keep this process waiting
process.exit(0);
