// Writes the components the generate/ scripts make. A script nests its placed groups as the picture is thought of; a
// `<Group>` is only a folder of the timeline (docs/decisions/tsx-expressions.md#layers-and-nodes), so what each one
// holds is written as a layer, or in a file of its own under <component>/ (core/tsx-upgrade.ts, the step from format 2.0).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { printTree } from '../../core/tsx-tree.ts';
import { upgrade } from '../../core/tsx-upgrade.ts';
import { parseTsx } from '../../ops/tsx-parse.ts';

const REPO = path.resolve(import.meta.dirname, '../..');

/** Writes each component (its file and source) with the files its groups go into, in place of those it had, and formats them. */
export function writeComponents(all: { file: string; src: string }[]) {
  const written: string[] = [];
  for (const { file, src } of all) {
    const name = path.basename(file);
    const was = parseTsx(src);
    const { files, notes } = upgrade([{ path: name, tree: was }], '2.0');
    if (notes.length) throw new Error(`${file}: ${notes.join('; ')}`);
    fs.rmSync(file.slice(0, -'.tsx'.length), { recursive: true, force: true });
    for (const f of files) {
      const to = path.join(path.dirname(file), f.path);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      const text = printTree(f.tree);
      // as the script laid it out where nothing had to change
      fs.writeFileSync(to, f.path === name && text === printTree(was) ? src : text);
      written.push(to);
    }
  }
  execFileSync('npx', ['oxfmt', ...written], { cwd: REPO, stdio: 'inherit' });
}
