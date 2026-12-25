// The engine as the Hub's Worker loads it (engine/build.ts bundles this into hub/engine/dist/engine.mjs, a module of its own
// the Worker imports on the first call that needs it, so no other request pays for it): node:fs is a file system in
// memory (web/src/node/fs.ts), and what the operations read from the MOGA repo (tokens, styles, skills) is put in it
// first, where ops/project.ts looks for it.
import fs from 'node:fs';
import path from 'node:path';
import REPO_FILES from 'moga-engine:repo-files';

process.env.MOGA_HOME ??= '/moga/home';
fs.mkdirSync(process.env.MOGA_HOME, { recursive: true });
for (const [f, t] of Object.entries(REPO_FILES as Record<string, string>)) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, t);
}

export { runOn, newProjectFiles, treeOf, REMOTE_CORE, offered, runsHere, describeOp } from './run.ts';
