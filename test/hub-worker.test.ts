// The Hub's engine in the runtime it is deployed to (hub/engine/build.ts, workerd as wrangler starts it): Node runs the
// engine from its source and allows what a Worker refuses, such as compiling Wasm from bytes, so only this sees an
// engine that does not start there. It makes a project, edits its TSX composition and reads it back.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unstable_startWorker } from 'wrangler';
import { parseJsonc } from '../scripts/uat-config.ts';
import { REPO } from './helpers.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-hub-worker-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const CARD = `export default (<Composition id="card" width={640} height={360} fps={30} duration={2}><Rect id="plate" x={320} y={180} w={100} h={50} fill="#ffffff" /></Composition>);`;
const WORKER = `
import { applyAll } from ${JSON.stringify(path.join(REPO, 'core/sync-patch.ts'))};
// not a literal in import(), so it stays a module of its own, as hub/engine.ts loads it
const BUILT = './engine/dist/engine.mjs';
const steps = async () => {
  const engine = await import(BUILT);
  const files = await engine.newProjectFiles('Launch');
  const made = Object.keys(files);
  const put = await engine.runOn(files, 'put_composition', { name: 'card', tsx: ${JSON.stringify(CARD)} });
  applyAll(files, put.changes);
  const bad = await engine.runOn(files, 'put_composition', { name: 'bad', tsx: ${JSON.stringify(CARD.replace('id="card"', 'id="bad"').replace('w={100}', 'w="wide"'))} })
    .then(() => 'written', (e) => e.message);
  const timeline = (await engine.runOn(files, 'timeline', { composition: 'card' })).result;
  const lint = (await engine.runOn(files, 'lint', { composition: 'card' })).result;
  return { made, changed: put.changes.map((c) => c.file), bad, elements: timeline.tracks.flatMap((t) => t.parts.map((p) => p.element)), errors: lint.errors };
};
export default { fetch: async () => Response.json(await steps().catch((e) => ({ failed: String(e.stack ?? e) }))) };
`;

test('the engine starts in a Worker and edits a TSX composition', { timeout: 180_000 }, async () => {
  execFileSync(process.execPath, [path.join(REPO, 'hub/engine/build.ts')], { cwd: REPO, stdio: 'pipe' });
  fs.mkdirSync(path.join(dir, 'engine'));
  fs.cpSync(path.join(REPO, 'hub/engine/dist'), path.join(dir, 'engine/dist'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.js'), WORKER);
  // the rules the Hub is deployed with: what makes each file beside the Worker a module of its kind
  const { rules, compatibility_date } = parseJsonc(fs.readFileSync(path.join(REPO, 'hub/wrangler.jsonc'), 'utf8')) as Record<string, unknown>;
  const flags = { compatibility_date, compatibility_flags: ['nodejs_compat'], find_additional_modules: true, rules };
  fs.writeFileSync(path.join(dir, 'wrangler.jsonc'), JSON.stringify({ name: 'hub-worker-test', main: 'index.js', ...flags }));
  // not `wrangler dev`: that watches the folder, and a file event told late reloads the Worker and cuts off the request
  const worker = await unstable_startWorker({
    config: path.join(dir, 'wrangler.jsonc'),
    dev: { watch: false, remote: false, inspector: false, server: { port: 0 }, logLevel: 'error' },
  });
  after(() => worker.dispose());
  // a Worker that cannot start leaves its requests waiting
  const refused = new Promise<never>((_, fail) =>
    worker.raw.on('error', (e: { reason?: string; cause?: unknown }) => fail(new Error(e.reason, { cause: e.cause }))),
  );
  const answer = worker.url.then(fetch).then((r) => r.json());
  const got = (await Promise.race([answer, refused])) as {
    failed?: string;
    made: string[];
    changed: string[];
    bad: string;
    elements: string[];
    errors: number;
  };
  assert.equal(got.failed, undefined);
  assert.ok(got.made.includes('moga.json'), got.made.join(', '));
  assert.ok(got.changed.includes('compositions/card.tsx'), got.changed.join(', '));
  assert.match(got.bad, /would not compile after this/);
  assert.deepEqual(got.elements, ['plate']);
  assert.equal(got.errors, 0);
});

test('the Hub bundles as it is deployed to production', { timeout: 180_000 }, () => {
  // the whole Worker with its own config: a rule that suits the engine alone may refuse what edge.ts imports
  const out = path.join(dir, 'out');
  execFileSync(
    process.execPath,
    [path.join(REPO, 'node_modules/wrangler/bin/wrangler.js'), 'deploy', '--dry-run', '--config', path.join(REPO, 'hub/wrangler.jsonc'), '--outdir', out],
    { cwd: REPO, stdio: 'pipe', env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } },
  );
  const wasm = fs.readdirSync(out, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.wasm'));
  for (const name of ['esbuild.wasm', 'format-dist-moga_format.wasm', 'format-dist-full-moga_format.wasm'])
    assert.ok(
      wasm.some((f) => f.endsWith(name)),
      `${name} is uploaded: ${wasm.join(', ')}`,
    );
});
