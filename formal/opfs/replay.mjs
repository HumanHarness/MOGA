// Replays the shortest AlwaysStarts counterexample of OpfsMirror.tla's Before config on the real web build, one step per model action, through
// the HTTP operations the Studio calls (POST /api/ops/<name>) and the browser's own storage:
//   Boot        open the tab (first visit: the starter project is seeded)
//   (another)   new_project "Other", so the starter can be deleted from it
//   Delete      delete_project on the starter, trash false, run from Other (/p/<id>/api/ops)
//   MirrorDir   wait for the mirror (moga.ts flushes every second): the starter is gone from OPFS
//   WriteOther  new_chat through the tab's default /api/ops, the starter's context (refused since the fix)
//   MirrorFile  wait for the mirror: moga/project/chats/<id>.json is in OPFS, moga.json is not
//   End, Boot   reload: the start fails reading /moga/project/moga.json
// Prints each step and exits 1 when the start failed (the bug is there), 0 when the tab started again.
// Needs `pnpm web:build` (web/dist). CHROMIUM=<path> picks the browser.
import path from 'node:path';
import { preview } from 'vite';
import { chromium } from 'playwright';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const server = await preview({
  configFile: path.join(repo, 'web/vite.config.ts'),
  root: repo,
  logLevel: 'error',
  build: { outDir: path.join(repo, 'web/dist') },
  preview: { port: 0, host: '127.0.0.1' },
});
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const page = await browser.newPage();
const started = () =>
  page
    .waitForFunction(() => globalThis.mogaInPage === true, null, { timeout: 90_000 })
    .then(
      () => true,
      () => false,
    );
const op = (name, input, at = '') =>
  page.evaluate(
    async ([n, i, a]) =>
      (await fetch(`${a}/api/ops/${n}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(i) })).json(),
    [name, input, at],
  );
const stored = () =>
  page.evaluate(async () => {
    const out = [];
    const walk = async (d, at) => {
      for await (const [n, h] of d) {
        if (h.kind === 'directory') await walk(h, `${at}${n}/`);
        else out.push(`${at}${n}`);
      }
    };
    await walk(await navigator.storage.getDirectory(), '');
    return out.filter((f) => f.startsWith('moga/project/'));
  });
const mirror = () => page.waitForTimeout(2500);

await page.goto(server.resolvedUrls.local[0]);
await started();
await mirror();
const starter = (await op('list_projects', {})).result.find((p) => p.dir === '/moga/project');
console.log('Boot        ', await stored());
const other = (await op('new_project', { name: 'Other' })).result;
const del = await op('delete_project', { id: starter.id, trash: false, close: true }, `/p/${other.id}`);
console.log('Delete      ', del.ok);
await mirror();
console.log('MirrorDir   ', await stored());
const chat = await op('new_chat', {});
console.log('WriteOther  ', chat.ok);
await mirror();
console.log('MirrorFile  ', await stored());
await page.reload();
const ok = await started();
const tile = await page.evaluate(() => document.getElementById('moga-boot-log')?.textContent?.trim());
console.log('End, Boot   ', ok ? 'started' : `failed: ${tile}`);
await browser.close();
await server.close();
process.exit(ok ? 0 : 1);
