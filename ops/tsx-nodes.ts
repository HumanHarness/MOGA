// A composition written in TSX (compositions/*.tsx), read and changed by its layers' nodes (docs/decisions/nodes.md,
// TB7): the Studio's tab column, MCP and agents all read the file as its tree (core/tsx-tree.ts, as live sync carries
// it) and write it through core/node-edits.ts, one edit a write, printed back canonically. The file is the one place the
// composition lives: the engine preview reloads from it, live sync sends it, the history keeps it.
import fs from 'node:fs';
import path from 'node:path';
import { printTree, type TsxEl, type TsxTree } from '../core/tsx-tree.ts';
import { addNode, deleteNodes, linkNodes, orderDrawn, renameNode, setDrawn, setValue, unlinkNodes, type NodeEdit, type Written } from '../core/node-edits.ts';
import { parseTsx } from './tsx-parse.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** The project's compositions written in TSX, by their path from the project's folder. */
export function tsxCompositions(dir: string): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    let names: fs.Dirent[];
    try {
      names = fs.readdirSync(path.join(dir, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of names) {
      const r = `${rel}/${d.name}`;
      if (d.isDirectory()) walk(r);
      else if (d.name.endsWith('.tsx')) out.push(r);
    }
  };
  walk('compositions');
  return out.sort();
}

/** A path the project's TSX compositions hold, or why not: no leaving the folder, only compositions/…/*.tsx. */
function checked(dir: string, rel: string): string {
  const norm = path.posix.normalize(rel.replace(/\\/g, '/').replace(/^\/+/, ''));
  if (!/^compositions\/.+\.tsx$/.test(norm) || norm.split('/').includes('..')) throw new Error(`"${rel}" is not a composition in TSX: compositions/<name>.tsx`);
  const file = path.join(dir, norm);
  if (!fs.existsSync(file)) throw new Error(`there is no ${norm}`);
  return norm;
}

/** A composition in TSX as its tree, with its text: what the tab column shows. A file that does not parse says why. */
export function readTsx(dir: string, rel: string): { path: string; tree: TsxTree; text: string } {
  const p = checked(dir, rel);
  const text = fs.readFileSync(path.join(dir, p), 'utf8');
  return { path: p, tree: parseTsx(text), text };
}

/** The layer of this id anywhere in the tree, and a way to put a changed one in its place. */
function layerOf(tree: TsxTree, id: string): { layer: TsxEl; put: (l: TsxEl) => TsxTree } | null {
  const find = (els: TsxEl[], put: (els: TsxEl[]) => TsxTree): ReturnType<typeof layerOf> => {
    for (let i = 0; i < els.length; i++) {
      const e = els[i]!;
      const swap = (x: TsxEl) => put(els.map((y, j) => (j === i ? x : y)));
      if (e.tag === 'Layer' && e.id === id) return { layer: e, put: swap };
      const inner = find(e.children, (children) => swap({ ...e, children }));
      if (inner) return inner;
    }
    return null;
  };
  return find(tree.root, (root) => ({ ...tree, root }));
}

function apply(layer: TsxEl, e: NodeEdit): Written {
  switch (e.edit) {
    case 'value':
      return setValue(layer, e.node, e.attr, e.value);
    case 'add':
      return addNode(layer, e.node, e.inputs ?? []);
    case 'delete':
      return deleteNodes(layer, e.nodes);
    case 'rename':
      return renameNode(layer, e.node, e.to);
    case 'link':
      return linkNodes(layer, e.from, e.to);
    case 'unlink':
      return unlinkNodes(layer, e.from, e.to);
    case 'order':
      return orderDrawn(layer, e.node, e.at);
    case 'drawn':
      return setDrawn(layer, e.node, e.drawn);
  }
}

/** One edit of one layer's nodes, written to the file (printed canonically) when node-edits takes it; refused, with
 * why, when it does not, and the file is left as it was. */
export function writeTsxNodes(dir: string, rel: string, layerId: string, e: NodeEdit): { path: string; tree: TsxTree; text: string } {
  const { path: p, tree } = readTsx(dir, rel);
  const found = layerOf(tree, layerId);
  if (!found) throw new Error(`${p} has no <Layer> "${layerId}"`);
  const w = apply(found.layer, e);
  if (!w.ok) throw new Error(w.why);
  const next = found.put(w.layer);
  const text = printTree(next);
  writeFileAtomic(path.join(dir, p), text);
  return { path: p, tree: next, text };
}
