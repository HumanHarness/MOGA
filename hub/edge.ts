// The Hub as Cloudflare runs it: worker.ts with esbuild-wasm, which builds the components of a live preview
// (hub/stage.ts) the way MOGA's own esbuild does. worker.ts itself stays free of it, so Node serves it as it is (local.ts).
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
import { reconcile } from './space.ts';
import { resumeDeletions } from './projects.ts';

let ready: Promise<void> | undefined;
const BUILD = {
  async build(o: Parameters<typeof esbuild.build>[0]) {
    // a Worker cannot compile WebAssembly from bytes: the module comes compiled with the script, and no web worker
    ready ??= esbuild.initialize({ wasmModule: wasm as WebAssembly.Module, worker: false });
    await ready;
    return esbuild.build(o);
  },
};

export default {
  fetch: (req: Request, env: Env, ctx: Parameters<typeof worker.fetch>[2]) => worker.fetch(req, { ...env, BUILD }, ctx),
  // once a day (wrangler.jsonc triggers): every space put in line (space.ts reconcile)
  // and every cloud project deletion that stopped half way carried on (projects.ts resumeDeletions)
  scheduled: (_: unknown, env: Env, ctx: Parameters<typeof worker.fetch>[2]) => ctx.waitUntil(resumeDeletions(env).then(() => reconcile(env))),
};
