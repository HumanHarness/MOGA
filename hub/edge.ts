// The Hub as Cloudflare runs it: worker.ts with esbuild-wasm, which builds the components of a package
// (hub/builds.ts) the way MOGA's own esbuild does. worker.ts itself stays free of it, so Node serves it as it is (local.ts).
import * as esbuild from 'esbuild-wasm/esm/browser.js';
// @ts-expect-error wrangler hands a .wasm import over compiled, as a WebAssembly.Module
import wasm from 'esbuild-wasm/esbuild.wasm';
import worker, { type Env } from './worker.ts';

// live sync's rooms: the Durable Object class wrangler.jsonc binds as ROOMS
export { Room } from './room.ts';
// the spaces whose storage the Hub counts: the Durable Object class wrangler.jsonc binds as SPACES
export { Space } from './space.ts';
// each package's tally of downloads and module loads: the Durable Object class wrangler.jsonc binds as TALLIES
export { Tally } from './tally.ts';
// the chunk ledger's shards: the Durable Object class wrangler.jsonc binds as LEDGERS
export { Ledger } from './ledger.ts';
import { checked } from './billing-check.ts';
import { remindStaff } from './billing-review.ts';
import { recoverOrgs } from './org-recovery.ts';
import { reconcile } from './space.ts';
import { carryAll } from './carry-over.ts';
import { sweep } from './projects.ts';
import { dataKeys, ledgerKeys, sealedR2 } from './at-rest.ts';
import { record } from './usage.ts';

let ready: Promise<void> | undefined;
const BUILD = {
  async build(o: Parameters<typeof esbuild.build>[0]) {
    // a Worker cannot compile WebAssembly from bytes: the module comes compiled with the script, and no web worker
    ready ??= esbuild.initialize({ wasmModule: wasm as WebAssembly.Module, worker: false });
    await ready;
    return esbuild.build(o);
  },
};

// what R2 keeps is sealed with HUB_DATA_KEY on its way in and opened on its way out (at-rest.ts)
const sealed = (env: Env): Env => ({ ...env, BLOBS: sealedR2(env.BLOBS, dataKeys(env), ledgerKeys(env)) });

export default {
  // each request counted by surface (usage.ts): what the web app, the desktop, the command line and agents cost
  async fetch(req: Request, env: Env, ctx: Parameters<typeof worker.fetch>[2]) {
    const t0 = Date.now();
    const res = await worker.fetch(req, { ...sealed(env), BUILD }, ctx);
    record(env.USAGE, req, res.status, Date.now() - t0);
    return res;
  },
  // once a day (wrangler.jsonc triggers): every publisher's packages put in line (space.ts reconcile), and what D1 kept
  // before rooms and spaces did carried into any still owed it (carry-over.ts), then chunks nobody holds deleted (the
  // chunk ledger's sweep, projects.ts sweep). A deletion that stopped half way is
  // carried on by its room's alarm, what a room let go by its space's alarm. What Waffo took is compared with what came
  // (billing-check.ts), and MOGA's staff hear of the payments that still wait for them (billing-review.ts)
  scheduled: (_: unknown, env: Env, ctx: Parameters<typeof worker.fetch>[2]) =>
    ctx.waitUntil(
      Promise.all([carryAll(sealed(env)).then(() => sweep(sealed(env))), reconcile(sealed(env)), recoverOrgs(env), checked(env).then(() => remindStaff(env))]),
    ),
};
