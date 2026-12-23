// Runs the checks of several formal models one after another (ci.yml's formal job; scripts/changes.ts formalGroups deals
// them), every one of them whatever the others said, and names the ones that failed.
//   node scripts/formal-ci.ts <model>…
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '..');
/** What a model runs before its check. */
const FIRST: Record<string, string[][]> = {
  opfs: [['formal/opfs/ack-research.mjs'], ['--import', './test/home.ts', 'formal/opfs/completion.mjs']],
};

const models = process.argv.slice(2);
if (!models.length) {
  console.error('usage: node scripts/formal-ci.ts <model>…');
  process.exit(2);
}
const failed: string[] = [];
for (const model of models) {
  console.log(`::group::${model}`);
  const start = Date.now();
  const ok = [...(FIRST[model] ?? []), [`formal/${model}/check.mjs`]].every(
    (args) => spawnSync(process.execPath, args, { cwd: REPO, stdio: 'inherit' }).status === 0,
  );
  console.log('::endgroup::');
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${model} ${((Date.now() - start) / 1000).toFixed(1)} s`);
  if (!ok) {
    failed.push(model);
    console.log(`::error title=formal ${model}::node formal/${model}/check.mjs failed: open its group in the log above`);
  }
}
if (failed.length) {
  console.error(`failed: ${failed.join(', ')}`);
  process.exit(1);
}
