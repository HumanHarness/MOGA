import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { declarations, type Definitions } from '../core/tsx-inputs.ts';
import type { TsxTree, TsxEl } from '../core/tsx-tree.ts';
import { movedView } from './format-files.ts';
import { parseTsx, tsxLines } from './tsx-parse.ts';

export function definitions(dir: string, rel: string, tree: TsxTree) {
  const defs: Definitions = Object.create(null);
  for (const top of tree.tops) {
    const m = /^import\s+(\w+)\s+from\s+["']([^"']+)["']/.exec(top.src);
    if (!m) continue;
    const tag = m[1]!,
      spec = m[2]!;
    const file = spec.startsWith('.') ? path.posix.join(path.posix.dirname(rel), spec) : path.posix.join('packages', spec);
    if (!file.endsWith('.tsx') || file.startsWith('..') || path.isAbsolute(file)) continue;
    try {
      const target = path.join(dir, file);
      const view = movedView(dir)?.[file];
      if (view === undefined && fs.realpathSync && path.relative(fs.realpathSync(dir), fs.realpathSync(target)).startsWith('..')) throw Error(file);
      if (file === rel) throw Error(file + ' → ' + file);
      const source = view ?? fs.readFileSync(target, 'utf8');
      const def = parseTsx(source);
      for (const t of def.tops) {
        const nested = /^import\s+\w+\s+from\s+["'](\.[^"']+)["']/.exec(t.src);
        if (nested && [file, rel].includes(path.posix.join(path.posix.dirname(file), nested[1]!))) throw Error(file + ' → ' + nested[1]);
      }
      if (!def.root[0]) continue;
      const callers: string[] = [];
      const visit = (e: TsxEl) => {
        if (e.tag === tag) callers.push(e.id);
        e.children.forEach(visit);
      };
      tree.root.forEach(visit);
      defs[tag] = {
        file,
        revision: createHash('sha256')
          .update(file + '\0' + source)
          .digest('hex'),
        inputs: declarations(def),
        root: def.root[0],
        source,
        lines: tsxLines(source),
        lets: def.lets ?? [],
        callers,
      };
    } catch {
      tree.importErrors = { ...tree.importErrors, [tag]: rel + ' → ' + file };
    }
  }
  if (Object.keys(defs).length) tree.definitions = defs;
  return tree;
}
