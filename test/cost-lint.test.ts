import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import { checkCost, checkReportLoops, checkRetryLoops, checkWorkerFirst } from '../scripts/cost-loops.ts';

test('cost/worker-first: a Worker with assets runs first only on its own paths', () => {
  assert.equal(checkWorkerFirst([{ rel: 'web/wrangler.jsonc', text: '{ "assets": { "run_worker_first": true } }' }])[0]?.rule, 'cost/worker-first');
  assert.deepEqual(checkWorkerFirst([{ rel: 'web/wrangler.jsonc', text: '{ "assets": { "run_worker_first": ["/api/*"] } }' }]), []);
  assert.deepEqual(checkWorkerFirst([{ rel: 'web/wrangler.uat.jsonc', text: '"run_worker_first": true' }]), []);
});

test('cost/retry-loop: a loop that calls the network waits between turns', () => {
  const bad = `async function f() {\n  while (!ok) {\n    ok = (await fetch('/x')).ok;\n  }\n}`;
  assert.equal(checkRetryLoops([{ rel: 'a.ts', text: bad }])[0]?.line, 2);
  assert.equal(checkRetryLoops([{ rel: 'a.ts', text: `for (;;) { await rpc('jobs', {}); }` }]).length, 1);
  assert.deepEqual(checkRetryLoops([{ rel: 'a.ts', text: `while (j.running) { await sleep(400); j = await op<Job>('jobs'); }` }]), []);
  assert.deepEqual(checkRetryLoops([{ rel: 'a.ts', text: `while (i < n) { i++; }` }]), []);
  // a reconnect loop: a fixed second is flagged, a wait that grows is not
  const reconnect = (wait: string) =>
    `while (!stop.signal.aborted) {\n  try { await fetch(url); } catch {}\n  await new Promise((r) => setTimeout(r, ${wait}));\n}`;
  assert.match(checkRetryLoops([{ rel: 'a.ts', text: reconnect('1000') }])[0]?.message ?? '', /never grows/);
  assert.deepEqual(
    checkRetryLoops([{ rel: 'a.ts', text: 'const GIVE_UP_MS = 1;\n' + reconnect('retryWait(failures)') }]).filter((x) => x.rule === 'cost/retry-loop'),
    [],
  );
});

test('cost/reconnect-forever: a reconnect gives up after a while and leaves the next try to the person', async () => {
  const { checkReconnects } = await import('../scripts/cost-loops.ts');
  const timer = `private lost() {\n  setTimeout(() => !this.stopped && this.open(), helloWait(this.retry++));\n}`;
  assert.equal(checkReconnects([{ rel: 'x.ts', text: timer }])[0]?.rule, 'cost/reconnect-forever');
  assert.deepEqual(checkReconnects([{ rel: 'x.ts', text: timer + '\nconst GIVE_UP_MS = 1;' }]), []);
  // live-copy.ts reconnects; live-sync.ts, which runs it, gives up
  assert.deepEqual(
    checkReconnects([
      { rel: 'ops/live-copy.ts', text: timer },
      { rel: 'ops/live-sync.ts', text: 'export const LINK_GIVE_UP_MS = 1;' },
    ]),
    [],
  );
  const loop = (body: string) => `while (!stop.signal.aborted) {\n  await fetch(url);\n  ${body}\n}`;
  assert.equal(checkRetryLoops([{ rel: 'a.ts', text: loop('await sleep(retryWait(failures));') }])[0]?.rule, 'cost/reconnect-forever');
  assert.deepEqual(checkRetryLoops([{ rel: 'a.ts', text: loop('if (givesUp(since, now)) return;\n  await sleep(retryWait(failures));') }]), []);
});

test('cost/report-loop: an uncaught error goes through noteError, never straight to the network', () => {
  assert.equal(checkReportLoops([{ rel: 'a.ts', text: `addEventListener('error', (e) => track('error', { e }));` }])[0]?.rule, 'cost/report-loop');
  assert.equal(checkReportLoops([{ rel: 'a.ts', text: `g.addEventListener?.('unhandledrejection', (e) => void fetch('/r'));` }]).length, 1);
  assert.deepEqual(
    checkReportLoops([{ rel: 'a.ts', text: `g.addEventListener?.('error', (e) => void (e.error && noteError('studio.uncaught', e.error)));` }]),
    [],
  );
});

test('the repository keeps the cost rules', () => {
  assert.deepEqual(checkCost(path.join(import.meta.dirname, '..')), []);
});
