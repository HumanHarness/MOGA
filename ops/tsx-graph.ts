import path from 'node:path';
import fs from 'node:fs';
import { findElement, setAttr } from '../core/tsx-attr.ts';
import { printTree } from '../core/tsx-tree.ts';
import { rigControls } from '../core/tsx-inputs.ts';
import { valueOf } from '../core/tsx-values.ts';
import { checkedMap, planMapping } from '../core/tsx-mapping.ts';
import { layoutTargets } from '../core/tsx-dependencies.ts';
import { compileTsx, compileTsxSources } from './tsx-compile.ts';
import { sourceFiles } from './engine-preview.ts';
import { parseTsx } from './tsx-parse.ts';
import { tsxCompositions } from './tsx-files.ts';
import { prepareTsxAttrs, readTsx } from './tsx-nodes.ts';
import { writeFileAtomic } from './write-atomic.ts';
import { refused } from '../core/error-code.ts';

type Change = {
  path: string;
  element: string;
  attr: string;
  value: string | null;
  guard: 'definition' | 'mapping' | 'layout' | 'independent' | 'control';
  expected: string | null;
  instance?: string;
};

export async function graphChange(dir: string, i: Change) {
  const { element, attr, value } = i;
  const changed = 'Source changed. Read it again.';
  if (i.guard === 'definition') {
    const caller = readTsx(dir, i.path);
    const at = findElement(caller.tree, i.instance ?? '');
    const def = 'el' in at ? caller.tree.definitions?.[at.el.tag] : undefined;
    if (!def || !/^(components|compositions)\//.test(def.file) || !def.file.endsWith('.tsx')) throw Error('Choose a local definition');
    const file = path.resolve(dir, def.file);
    if (def.revision !== i.expected) throw Error(changed);
    const result = setAttr(parseTsx(def.source), element, attr, value);
    if (!result.ok) throw refused(result);
    const proposed = printTree(result.tree);
    const key = file.split(path.sep).join('/');
    const seen = new Map<string, string>();
    for (const rel of tsxCompositions(dir)) {
      const { entry, files } = sourceFiles(path.join(dir, rel));
      if (!(key in files)) continue;
      seen.set(entry, files[entry]!);
      const test = await compileTsxSources(entry, { ...files, [key]: proposed });
      if (!test.composition) throw Error(rel + ' ' + JSON.stringify(test.diagnostics));
    }
    if (!seen.size || fs.readFileSync(file, 'utf8') !== def.source) throw Error(changed);
    for (const [p, text] of seen) if (fs.readFileSync(p, 'utf8') !== text) throw Error(changed);
    writeFileAtomic(file, proposed);
    return readTsx(dir, caller.path);
  }
  const plan = prepareTsxAttrs(dir, i.path, (tree) => {
    const found = findElement(tree, element);
    if ('why' in found) throw refused(found);
    const el = found.el,
      prev = el.attrs[attr] ?? null;
    if (prev !== i.expected) throw Error(changed);
    if (i.guard === 'control') {
      if (el.tag !== 'Null' || (attr !== 'controls' && !Object.hasOwn(rigControls(el), attr))) throw Error('Choose a declared control');
    } else if (i.guard === 'independent') {
      const proposal = planMapping(tree, element, { attr, action: 'keys', expected: i.expected });
      if (value !== proposal.value) throw Error(changed);
    } else if (i.guard === 'layout') {
      const from = prev === null ? null : valueOf(prev);
      const to = value === null ? null : valueOf(value);
      if (
        tree.definitions?.[el.tag]?.inputs[attr]?.type !== 'layout' ||
        (from && (from.kind !== 'ref' || from.list)) ||
        (to && (to.kind !== 'ref' || to.list || !layoutTargets(tree, el.id, attr).some((t) => t.value === to.ids[0])))
      )
        throw Error('Invalid layout binding');
    } else checkedMap(tree, element, attr, value);
    return [{ element, attr, value }];
  });
  const check = await compileTsx(dir, plan.path, plan.text);
  if (!check.composition || check.diagnostics.some((d) => d.severity === 'error'))
    throw Error(check.diagnostics.find((d) => d.severity === 'error')?.message ?? 'Invalid graph edit');
  return plan.write();
}
