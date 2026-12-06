// Replays counterexamples of StageHello.tla on a real web build. The late-open one (configs PR574 and Before):
//   Fetch       open the tab: the Studio fetches the stage page's HTML at once
//   (wait)      WAIT ms on the start screen (default 12 s): long enough for the first hello timer to go by
//   Mount       open a copy of the official sample: the preview's web view starts its stage page
//   PageStalls  the first HOLD (default 1) stage scripts the preview's frame asks for are never answered
// With FONT=n (config Timers: PageDies), the page starts and says hello but its first load never finishes: the first
// n font files its frame asks for are never answered.
// Then it waits up to 150 s for the preview to draw (window.MOGA.compiled in its about:srcdoc frame). Prints each step
// and exits 0 when it drew (the Studio started the page again), 1 when it never did (the bug is there).
// URL=<origin> replays against a running site (https://app.trymoga.app is the deployed one); otherwise it serves
// web/dist (`pnpm web:build`). CHROMIUM=<path> picks the browser.
import path from 'node:path';
import { chromium } from 'playwright';

const WAIT = Number(process.env.WAIT ?? 12000);
const HOLD = Number(process.env.HOLD ?? (process.env.FONT ? 0 : 1));
const FONT = Number(process.env.FONT ?? 0);
const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
let server = null;
let url = process.env.URL;
if (!url) {
  const { preview } = await import('vite');
  server = await preview({
    configFile: path.join(repo, 'web/vite.config.ts'),
    root: repo,
    logLevel: 'error',
    build: { outDir: path.join(repo, 'web/dist') },
    preview: { port: 0, host: '127.0.0.1' },
  });
  url = server.resolvedUrls.local[0];
}
const t0 = Date.now();
const say = (s) => console.log(`${String(Date.now() - t0).padStart(6)} ms  ${s}`);
const browser = await chromium.launch({
  ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
  // a sandboxed frame in a process of its own: Playwright does not see its requests to hold them
  args: ['--disable-features=IsolateSandboxedIframes'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
let held = 0;
// the preview's frame is an about:srcdoc page (some Chromium builds report it as about:blank); a cover's is /stage.html
const preview = (frame) => !!frame?.parentFrame() && frame.url().startsWith('about:');
await context.route(/\/assets\/stage-[^/]*\.js$/, (route, req) => {
  let frame = null;
  try {
    frame = req.frame();
  } catch {
    // a service worker's request has no frame
  }
  if (preview(frame) && held < HOLD) {
    held++;
    return say(`PageStalls: the preview's stage script is held (${held}/${HOLD})`);
  }
  if (preview(frame)) say('the preview asks for its stage script again: answered');
  return route.continue();
});
let fonts = 0;
await context.route(/\.woff2$/, (route, req) => {
  let frame = null;
  try {
    frame = req.frame();
  } catch {
    // a service worker's request has no frame
  }
  if (preview(frame) && fonts < FONT) {
    fonts++;
    return say(`PageDies: a font the preview's load waits on is held (${fonts}/${FONT})`);
  }
  return route.continue();
});
const page = await context.newPage();
await page.goto(url, { waitUntil: 'load', timeout: 90_000 });
say(`Fetch: ${url} open, waiting ${WAIT} ms on the start screen`);
await page.waitForTimeout(WAIT);
// the usage-statistics question comes a few seconds after the start screen, over it
await page
  .getByText(/^(No thanks|不用了)$/)
  .first()
  .click({ timeout: 10_000 })
  .catch(() => {});
await page
  .getByText(/Open a copy|打开副本/)
  .first()
  .click({ timeout: 30_000 });
say('Mount: a copy of the sample opened');
let ran = false;
for (const end = Date.now() + 150_000; Date.now() < end && !ran;) {
  await page.waitForTimeout(2000);
  for (const f of page.frames())
    if (preview(f))
      ran ||= await f
        .evaluate(() => !!globalThis.MOGA?.compiled && !!document.querySelector('#stage *') && document.fonts.status === 'loaded')
        .catch(() => false);
}
say(ran ? 'the preview drew: its stage was started again' : 'the preview never drew: no restart came');
await browser.close();
await server?.close();
process.exit(ran ? 0 : 1);
