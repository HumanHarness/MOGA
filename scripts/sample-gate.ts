// The official sample opens on an iPad (DP9): the web build in WebKit at an iPad Pro 11's size, from the start screen
// as a person opens it ("Open a copy" on the Marketplace's sample), then once more after a reload. Each must show the
// preview's first frame (the stage's stage-ready) within its budget, and the launch splash must never come back after
// the app started (the tab dying and loading again looks exactly like that). Needs the network (the sample comes from
// the Marketplace) and a full web build, so it runs locally before a change to the preview lands, not in CI.
//   pnpm web:build && node scripts/sample-gate.ts [--dist web/dist] [--cold 20000] [--warm 15000]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { preview } from 'vite';
import { webkit, devices } from 'playwright';

const repo = path.resolve(import.meta.dirname, '..');
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1]! : d;
};
const dist = path.resolve(repo, arg('--dist', 'web/dist'));
const budget = { cold: Number(arg('--cold', '20000')), warm: Number(arg('--warm', '15000')) };
if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error(`no web build in ${dist}: run pnpm web:build`);

const server = await preview({
  configFile: path.join(repo, 'web/vite.config.ts'),
  logLevel: 'error',
  build: { outDir: dist },
  preview: { port: 0, host: '127.0.0.1' },
});
const base = server.resolvedUrls!.local[0]!;
// a profile kept on disk, as a home-screen app has: the web build keeps the project in the browser's storage
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-sample-gate-'));
const ctx = await webkit.launchPersistentContext(profile, { ...devices['iPad Pro 11 landscape'] });
const page = ctx.pages()[0] ?? (await ctx.newPage());
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
// when the launch splash was last on screen (ms on the page's clock)
await page.addInitScript(() => {
  const w = window as unknown as { splashAt: number };
  w.splashAt = 0;
  new MutationObserver(() => {
    if (document.querySelector('[data-testid="splash-logo"]')) w.splashAt = performance.now();
  }).observe(document, { subtree: true, childList: true });
});
const splashAt = () => page.evaluate(() => (window as unknown as { splashAt: number }).splashAt);
const drawn = () => page.locator('[data-testid="stage-ready"]').waitFor({ state: 'attached', timeout: 120000 });
const problems: string[] = [];
const result: Record<string, unknown> = {};
try {
  await page.goto(base);
  await page.getByText('Open a copy').first().waitFor({ timeout: 120000 });
  await page
    .getByText(/No thanks/)
    .click({ timeout: 3000 })
    .catch(() => {});
  const booted = await splashAt();
  let t = Date.now();
  await page.getByText('Open a copy').first().click();
  await drawn();
  result.coldMs = Date.now() - t;
  if ((await splashAt()) > booted + 1) problems.push('the launch splash came back while the sample opened');
  // the copy is written to the browser's storage as it opens; a home-screen app is not reloaded the instant it shows
  await page.waitForTimeout(3000);
  t = Date.now();
  await page.reload();
  await drawn();
  result.warmMs = Date.now() - t;
  if ((result.coldMs as number) > budget.cold) problems.push(`cold open took ${result.coldMs} ms (budget ${budget.cold})`);
  if ((result.warmMs as number) > budget.warm) problems.push(`open after a reload took ${result.warmMs} ms (budget ${budget.warm})`);
} catch (e) {
  problems.push(String((e as Error).message ?? e).split('\n')[0]!);
  await page.screenshot({ path: path.join(repo, 'out/sample-gate-failed.png') }).catch(() => {});
} finally {
  await ctx.close();
  await server.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
console.log(JSON.stringify({ ...result, errors: errors.slice(0, 5) }));
if (problems.length) {
  console.error(`sample gate failed:\n  ${problems.join('\n  ')}`);
  process.exitCode = 1;
} else console.log('sample gate: the official sample opens in WebKit at an iPad’s size');
