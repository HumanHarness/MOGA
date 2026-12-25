// restore of one element of a TSX composition: it goes back to how it was in a version, the rest of the film stays as it
// is now. Part of the operation registry (DP6), routed by ops/registry/tsx-ops.ts, which refuses one that would not compile.
import fs from 'node:fs';
import path from 'node:path';
import type { RpcInput, RpcResults } from '../../core/operation-rpc.ts';
import { same } from '../../core/sync-patch.ts';
import { findElement, swapAt } from '../../core/tsx-attr.ts';
import { isTree, printTree, type TsxEl, type TsxTop, type TsxTree } from '../../core/tsx-tree.ts';
import type { Context } from '../context.ts';
import * as history from '../history.ts';
import { fileAt } from '../review.ts';
import { parseTsx } from '../tsx-parse.ts';

type Hit = { path: string[]; el: TsxEl };
const hitOf = (tree: TsxTree, name: string): Hit | null => {
  const f = findElement(tree, name);
  return 'why' in f ? null : f;
};

/** The names a statement brings into the file: what an import takes, what a const is called. */
const namesOf = (top: TsxTop): string[] =>
  (/^import\s+([\s\S]+?)\s+from\b/.exec(top.src)?.[1] ?? /^(?:export\s+)?const\s+(\w+)/.exec(top.src)?.[1] ?? '').match(/\w+/g) ?? [];

/** The statements of the file now, with those `el` names that went since it was there, each after the one it followed. */
function topsFor(el: TsxEl, then: TsxTop[], now: TsxTop[]): TsxTop[] {
  const tops = [...now];
  const words = (s: string) => new Set<string>(s.match(/\w+/g));
  let used = words(JSON.stringify(el));
  for (let more = true; more;) {
    more = false;
    for (const [k, top] of then.entries()) {
      if (tops.some((t) => t.id === top.id) || !namesOf(top).some((n) => used.has(n))) continue;
      const before = then.slice(0, k).findLast((t) => tops.some((x) => x.id === t.id));
      tops.splice(before ? tops.findIndex((t) => t.id === before.id) + 1 : 0, 0, top);
      // a const may name another
      used = new Set([...used, ...words(top.src)]);
      more = true;
    }
  }
  return tops;
}

/** Puts one element back to how it was in a version (before: just before it): there then and now, it is replaced where
 * it is; gone since, it comes back at its place in its group (in the film itself when that group is gone too), with the
 * imports it needs; not there then, it is taken out. */
export function tsxRestore(ctx: Context, rel: string, i: RpcInput<'restore'>): RpcResults['restore'] {
  const { project } = ctx;
  const { composition, element } = i as { composition: string; element: string };
  const commit = history.get(project, i.commit);
  const to = i.before ? commit.parent : commit.id;
  const then = to ? fileAt(project, to, rel) : undefined;
  if (!isTree(then)) throw new Error(`${rel} was not there in that version, or did not read: go back to a later version, or restore the whole project`);
  const file = path.join(project.dir, rel);
  const now = parseTsx(fs.readFileSync(file, 'utf8'));
  const was = hitOf(then, element);
  const is = hitOf(now, element);
  const answer = (files: string[]) => ({ to, composition, element, files });
  if (same(was?.el, is?.el)) return answer([]);
  let { root } = now;
  if (was && is) root = swapAt(root, is.path, () => was.el);
  else if (is) root = swapAt(root, is.path.slice(0, -1), (up) => ({ ...up, children: up.children.filter((e) => e !== is.el) }));
  else if (was) {
    const group = was.path.slice(0, -1);
    const groupIn = (tree: TsxTree) => (group.length > 1 ? hitOf(tree, group.join('/'))?.el : tree.root[0]);
    const at = groupIn(then)!.children.indexOf(was.el);
    const home = group.length > 1 && groupIn(now) ? group : [now.root[0]!.id];
    root = swapAt(root, home, (up) => ({ ...up, children: up.children.toSpliced(at, 0, was.el) }));
  }
  fs.writeFileSync(file, printTree({ ...now, root, tops: was ? topsFor(was.el, then.tops, now.tops) : now.tops }));
  return answer([rel]);
}
