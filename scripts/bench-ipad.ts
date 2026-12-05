// The web version on an iPad, measured as a person uses it, for before/after numbers on a change that touches what the
// tab holds or draws: Playwright's WebKit at an iPad Pro 11's size (Chinese, light), from the start screen it opens a
// copy of the official sample from the Marketplace, opens MOGA 宣传片 (94 s) in the preview from the library and plays
// it from 0 s. It reports the web content process's memory (RSS, sampled every 200 ms), the longest main-thread stall
// while the film opens, the stage's elements and compositing layers, and, for every WINDOW seconds of the film played,
// the peak memory, the frames drawn per second and the elements on screen: what a "heavy stretch" predictor is
// calibrated on. Linux WebKit is never killed for its memory as iOS kills a tab, so compare builds, not absolutes, and
// run each a few times (a, b, a, b). Needs the network (the sample comes from the Marketplace) and a web build.
//   pnpm web:build && node scripts/bench-ipad.ts [--dist web/dist] [--play 60] [--out out/bench-ipad.json] [--css '<rules>']
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { preview } from 'vite';
import { webkit, devices, type Frame } from 'playwright';

const repo = path.resolve(import.meta.dirname, '..');
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1]! : d;
};
const dist = path.resolve(repo, arg('--dist', 'web/dist'));
const PLAY = Number(arg('--play', '60'));
const WINDOW = 2;
const out = path.resolve(repo, arg('--out', 'out/bench-ipad.json'));
if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error(`no web build in ${dist}: run pnpm web:build`);

/** RSS (MB) of each WebKit process kind; the web content process is the tab. */
function rss(): Record<string, number> {
  const now: Record<string, number> = {};
  const ps = execSync('ps -eo rss=,args=').toString();
  for (const line of ps.split('\n')) {
    const m = /^\s*(\d+)\s+(.*(Web|Network)Process.*)$/.exec(line);
    if (!m || !/webkit|WPE|WebKit/.test(m[2]!)) continue;
    const kind = /WebProcess/.test(m[2]!) ? 'web' : 'network';
    now[kind] = (now[kind] ?? 0) + Number(m[1]) / 1024;
  }
  return now;
}
const samples: { at: number; web: number }[] = [];
const timer = setInterval(() => samples.push({ at: Date.now(), web: Math.round(rss().web ?? 0) }), 200);
const peakSince = (t: number) => Math.max(0, ...samples.filter((s) => s.at >= t).map((s) => s.web));

const server = await preview({
  configFile: path.join(repo, 'web/vite.config.ts'),
  logLevel: 'error',
  build: { outDir: dist },
  preview: { port: 0, host: '127.0.0.1' },
});
const base = server.resolvedUrls!.local[0]!;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-ipad-'));
const ctx = await webkit.launchPersistentContext(profile, { ...devices['iPad Pro 11 landscape'], locale: 'zh-CN', colorScheme: 'light' });
const page = ctx.pages()[0] ?? (await ctx.newPage());
const result: Record<string, unknown> = { dist: path.relative(repo, dist) };
// --css: rules added to every page (the stage's too), to see what one kind of drawing costs: '.layer{filter:none!important}'
const css = arg('--css', '');
if (css) {
  result.css = css;
  await page.addInitScript((rules: string) => {
    const add = () => document.head.appendChild(Object.assign(document.createElement('style'), { textContent: rules }));
    if (document.head) add();
    else document.addEventListener('DOMContentLoaded', add);
  }, css);
}
/** The stage's frame: the preview's page, the one holding the film's elements. */
const stage = (): Frame | undefined =>
  page
    .frames()
    .filter((f) => f.url() === 'about:srcdoc')
    .at(-1);
const stageCounts = async () =>
  (await stage()
    ?.evaluate(() => {
      const all = [...document.querySelectorAll<HTMLElement>('.layer')];
      return {
        nodes: document.getElementsByTagName('*').length,
        layers: all.length,
        shown: all.filter((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed').length,
        promoted: all.filter((e) => getComputedStyle(e).willChange !== 'auto').length,
      };
    })
    .catch(() => null)) ?? null;

try {
  await page.goto(base);
  await page.getByText('打开副本').first().waitFor({ timeout: 120000 });
  await page
    .getByText(/No thanks|不用了|跳过/)
    .click({ timeout: 3000 })
    .catch(() => {});
  await page.getByText('打开副本').first().click();
  await page.locator('[data-testid="stage-ready"]').waitFor({ state: 'attached', timeout: 120000 });
  // the first visit's appearance card and the tour: through, as a person who says next
  for (let i = 0; i < 6; i++) {
    const b = page.getByText(/^(下一步|开始|完成|跳过|知道了|好的|开始使用|不用了)$/).first();
    if (!(await b.isVisible().catch(() => false))) break;
    await b.click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(800);
  }
  await page
    .getByText('跳过引导')
    .first()
    .click({ timeout: 2000 })
    .catch(() => {});
  await page.keyboard.press('Escape');
  await page.waitForTimeout(5000);
  result.openedMB = peakSince(Date.now() - 1000);
  // the main thread's stalls while the film opens (animation frames further apart than 100 ms)
  await page.evaluate(() => {
    const w = window as unknown as { stalls: number[] };
    w.stalls = [];
    let last = performance.now();
    const tick = () => {
      const n = performance.now();
      if (n - last > 100) w.stalls.push(Math.round(n - last));
      last = n;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.getByText('素材', { exact: true }).first().click();
  await page
    .getByPlaceholder(/名字、标签/)
    .first()
    .fill('宣传片');
  await page.keyboard.press('Enter');
  const t0 = Date.now();
  // the card's open button (the card itself only picks it)
  await page.getByLabel('打开合成 MOGA 宣传片', { exact: true }).nth(1).click({ timeout: 15000 });
  await page
    .getByText('94.3 s', { exact: false })
    .first()
    .waitFor({ timeout: 15000 })
    .catch(() => {});
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.querySelector('[data-testid="stage-loading"],[data-testid="stage-slow"]'), null, {
    timeout: 120000,
    polling: 200,
  });
  result.loadMs = Date.now() - t0;
  await page.waitForTimeout(3000);
  result.loadPeakMB = peakSince(t0);
  result.longestStallMs = Math.max(0, ...(await page.evaluate(() => (window as unknown as { stalls: number[] }).stalls)));
  result.stage = await stageCounts();
  // from 0 s, playing
  const time = page.getByLabel('跳到时间（秒或 分:秒）').first();
  await time.fill('0');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2000);
  // frames the stage's page draws: its animation frames, counted
  await stage()?.evaluate(() => {
    const w = window as unknown as { drawn: number };
    w.drawn = 0;
    const tick = () => {
      w.drawn++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const drawn = async () =>
    (await stage()
      ?.evaluate(() => (window as unknown as { drawn: number }).drawn)
      .catch(() => NaN)) ?? NaN;
  await page.getByLabel('播放', { exact: true }).first().click();
  const windows: { from: number; to: number; peakMB: number; fps: number; shown: number | null }[] = [];
  const startAt = Date.now();
  let last = { at: startAt, t: 0, n: await drawn() };
  const playhead = async () => {
    const v = await time.inputValue().catch(() => '');
    const m = /(?:(\d+):)?(\d+(?:\.\d+)?)/.exec(v);
    return m ? Number(m[1] ?? 0) * 60 + Number(m[2]) : NaN;
  };
  while (Date.now() - startAt < PLAY * 1000) {
    const from = Date.now();
    await page.waitForTimeout(WINDOW * 1000);
    const t = await playhead();
    const counts = await stageCounts();
    const n = await drawn();
    const fps = +((n - last.n) / ((Date.now() - last.at) / 1000)).toFixed(1);
    windows.push({ from: +last.t.toFixed(2), to: +t.toFixed(2), peakMB: peakSince(from), fps, shown: counts?.shown ?? null });
    last = { at: Date.now(), t, n };
  }
  result.playPeakMB = Math.max(...windows.map((w) => w.peakMB));
  result.playLowMB = Math.min(...windows.map((w) => w.peakMB));
  result.windows = windows;
} finally {
  clearInterval(timer);
  await ctx.close();
  await server.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(result, null, 2));
const { windows, ...head } = result as { windows?: { from: number; to: number; peakMB: number; fps: number; shown: number | null }[] };
console.log(JSON.stringify(head));
for (const w of windows ?? [])
  console.log(
    `${w.from.toFixed(1).padStart(5)}–${w.to.toFixed(1).padEnd(5)} s  ${String(w.peakMB).padStart(5)} MB  ${String(w.fps).padStart(5)} fps  ${w.shown ?? '?'} shown`,
  );
