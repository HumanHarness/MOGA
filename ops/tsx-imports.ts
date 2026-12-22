import path from 'node:path';
import type { TsxTree } from '../core/tsx-tree.ts';

// package_spec in the compiler accepts local scopes and names outside the Hub's publishing alphabet.
function packagePath(spec: string) {
  const [scope, name, ...file] = spec.slice(1).split('/');
  return !!scope && !!name && file.length > 0 && [scope, name, ...file].every((part) => part && part !== '.' && part !== '..' && !/[\\:\0]/.test(part));
}

/** The format reader puts the decoded module specifier in the top's id (engine/format/src/parse.rs). */
export function tsxImports(dir: string, r: { rel: string; tree: TsxTree }) {
  return r.tree.tops.flatMap((top) => {
    if (!top.id.startsWith('import:')) return [];
    const spec = top.id.slice('import:'.length);
    if (!spec.endsWith('.tsx')) return [];
    const pkg = spec.startsWith('@');
    if (pkg ? !packagePath(spec) : !/^\.\.?\//.test(spec)) return [];
    const abs = pkg ? path.resolve(dir, 'packages', spec) : path.resolve(dir, path.dirname(r.rel), spec);
    const rel = path.relative(dir, abs).split(path.sep).join('/');
    return [{ top, spec, abs, rel, inside: !rel.startsWith('../') && !path.isAbsolute(rel) }];
  });
}
