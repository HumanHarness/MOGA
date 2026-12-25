// The Hub's engine in the runtime it is deployed to (hub/engine/build.ts, workerd through `wrangler dev`): Node runs the
// engine from its source and allows what a Worker refuses, such as compiling Wasm from bytes, so only this sees an
// engine that does not start there. It makes a project, edits its TSX composition and reads it back.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REPO } from './helpers.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-hub-worker-'));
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
  const config = fs.readFileSync(path.join(REPO, 'hub/wrangler.jsonc'), 'utf8');
  const rules = /"rules": \[[\s\S]*?\n {2}\],/.exec(config)![0];
  const date = /"compatibility_date": "[^"]+"/.exec(config)![0];
  fs.writeFileSync(
    path.join(dir, 'wrangler.jsonc'),
    `{ "name": "hub-worker-test", "main": "index.js", ${date}, "compatibility_flags": ["nodejs_compat"], "find_additional_modules": true, ${rules} }`,
  );
  const worker = spawn(process.execPath, [path.join(REPO, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '--local', '--port', '0', '--inspector-port', '0'], {
    cwd: dir,
    env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' },
  });
  after(() => {
    worker.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  let said = '';
  const url = await new Promise<string>((ok, fail) => {
    const hear = (b: Buffer) => {
      said += b;
      const at = /Ready on (http:\S+)/.exec(said);
      if (at) ok(at[1]!);
      if (said.includes('Build failed')) fail(new Error(said));
    };
    worker.stdout.on('data', hear);
    worker.stderr.on('data', hear);
    worker.on('exit', () => fail(new Error(`wrangler dev ended: ${said}`)));
  });
  const got = (await (await fetch(url)).json()) as { failed?: string; made: string[]; changed: string[]; bad: string; elements: string[]; errors: number };
  assert.equal(got.failed, undefined);
  assert.ok(got.made.includes('moga.json'), got.made.join(', '));
  assert.ok(got.changed.includes('compositions/card.tsx'), got.changed.join(', '));
  assert.match(got.bad, /would not compile after this/);
  assert.deepEqual(got.elements, ['plate']);
  assert.equal(got.errors, 0);
});
