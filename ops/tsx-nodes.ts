// A composition written in TSX (compositions/*.tsx), read and changed by its layers' nodes (docs/decisions/nodes.md,
// TB7): the Studio's tab column, MCP and agents all read the file as its tree (core/tsx-tree.ts, as live sync carries
// it) and write it through core/node-edits.ts, one edit a write, printed back canonically. The file is the one place the
// composition lives: the engine preview reloads from it, live sync sends it, the history keeps it.
import fs from 'node:fs';
import path from 'node:path';
import { printTree, type TsxEl, type TsxLines, type TsxTree } from '../core/tsx-tree.ts';
import {
  addNode,
  deleteNodes,
  editTop,
  linkNodes,
  chainAfter,
  orderDrawn,
  renameNode,
  setDrawn,
  setValue,
  unlinkNodes,
  type NodeEdit,
  type Written,
} from '../core/node-edits.ts';
import { idsIn } from '../core/tsx-tracks.ts';
import { compLayers } from '../core/tsx-dependencies.ts';
import { findElement, setAttr } from '../core/tsx-attr.ts';
import { editTree, type TsxEdit } from '../core/tsx-edits.ts';
import { editFrame, emptyFile, keepPlaces, placeNodes, type FrameEdit, type GraphFile } from '../core/node-places.ts';
import { definitions } from './tsx-definitions.ts';
import { parseTsx, tsxLines } from './tsx-parse.ts';
import { writeFileAtomic } from './write-atomic.ts';
import { refused } from '../core/error-code.ts';
import { behind, formatOf, migrateFrom } from '../core/tsx-migrate.ts';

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

/** Where the graph view draws a composition's nodes: `compositions/<name>.graph.json` beside its file. */
export const graphPath = (rel: string) => rel.replace(/\.tsx$/, '.graph.json');

/** A composition's graph.json (core/node-places.ts): its places, null when it has none, or why it could not be read
 * (it does not parse, or is not a graph file); a broken one is said, never taken as empty. */
export function readPlaces(dir: string, rel: string): { places: GraphFile | null; placesWhy?: string } {
  const file = path.join(dir, graphPath(rel));
  if (!fs.existsSync(file)) return { places: null };
  try {
    const f = JSON.parse(fs.readFileSync(file, 'utf8')) as GraphFile;
    if (!f || typeof f !== 'object' || typeof f.layers !== 'object' || f.layers === null) throw new Error('it has no "layers"');
    return { places: f };
  } catch (e) {
    return { places: null, placesWhy: `${graphPath(rel)} could not be read: ${(e as Error).message}` };
  }
}

const writePlaces = (dir: string, rel: string, f: GraphFile) => writeFileAtomic(path.join(dir, graphPath(rel)), JSON.stringify(f, null, 2) + '\n');

/** A composition in TSX as its tree, with its text, which lines write which element (the code panel, tsx-parse.ts tsxLines)
 * and the places of its nodes in the graph view (graph.json, null when it has none): what the tab column, the code
 * panel and the graph view show. A file that does not parse says why. */
export function readTsx(
  dir: string,
  rel: string,
): { path: string; tree: TsxTree; text: string; lines: TsxLines[]; places: GraphFile | null; placesWhy?: string } {
  const p = checked(dir, rel);
  const text = movedForReading(dir, fs.readFileSync(path.join(dir, p), 'utf8'));
  return { path: p, tree: definitions(dir, p, parseTsx(text)), text, lines: tsxLines(text), ...readPlaces(dir, p) };
}

/** A composition's text as it reads in this MOGA's format: a view of a public link in an older one (a project its owner
 * has not opened since) cannot be moved on disk, so what it shows is moved in memory, as the engine draws it
 * (ops/engine-preview.ts sourceFiles). A project that may change is moved on disk before it is read (convert_project),
 * so its text is the file's. */
function movedForReading(dir: string, text: string): string {
  let format: unknown;
  let view: unknown;
  try {
    ({ format, view } = JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')) as { format?: unknown; view?: unknown });
  } catch {
    return text;
  }
  const from = formatOf(format);
  if (!behind(from) || !view) return text;
  try {
    const tree = parseTsx(text);
    const moved = migrateFrom(tree, from).tree;
    return JSON.stringify(moved) === JSON.stringify(tree) ? text : printTree(moved);
  } catch {
    return text;
  }
}

/** The layer of this id anywhere in the tree, and a way to put a changed one in its place. */
export function layerOf(tree: TsxTree, id: string, allowText = false): { layer: TsxEl; put: (l: TsxEl) => TsxTree } | null {
  // A Text nested in another drawing is a node, even when a Group holds it.
  const text = allowText ? compLayers(tree).find((e) => e.tag === 'Text' && e.id === id) : undefined;
  const find = (els: TsxEl[], put: (els: TsxEl[]) => TsxTree): ReturnType<typeof layerOf> => {
    for (let i = 0; i < els.length; i++) {
      const e = els[i]!;
      const swap = (x: TsxEl) => put(els.map((y, j) => (j === i ? x : y)));
      if ((e.tag === 'Layer' && e.id === id) || e === text) return { layer: e, put: swap };
      const inner = find(e.children, (children) => swap({ ...e, children }));
      if (inner) return inner;
    }
    return null;
  };
  return find(tree.root, (root) => ({ ...tree, root }));
}

/** The composition the file exports, and a way to put a changed one in its place. */
function compositionOf(tree: TsxTree): { layer: TsxEl; put: (c: TsxEl) => TsxTree } | null {
  const i = tree.root.findIndex((e) => e.tag === 'Composition');
  return i < 0 ? null : { layer: tree.root[i]!, put: (c) => ({ ...tree, root: tree.root.map((e, j) => (j === i ? c : e)) }) };
}

function apply(layer: TsxEl, e: NodeEdit, tree: TsxTree): Written {
  switch (e.edit) {
    case 'value':
      return setValue(layer, e.node, e.attr, e.value);
    case 'add':
      return addNode(layer, e.node, e.inputs, layer.tag === 'Text' ? idsIn(tree) : undefined);
    case 'delete':
      return deleteNodes(layer, e.nodes);
    case 'rename':
      return renameNode(layer, e.node, e.to);
    case 'link':
      return linkNodes(layer, e.from, e.to);
    case 'unlink':
      return unlinkNodes(layer, e.from, e.to);
    case 'order':
      return 'after' in e ? chainAfter(layer, e.node, e.after) : orderDrawn(layer, e.node, e.at);
    case 'drawn':
      return setDrawn(layer, e.node, e.drawn);
  }
}

/** The composition's own children, for keepPlaces: none when the file has no `<Composition>`, so its places go. */
const topOf = (tree: TsxTree, renamed: Record<string, string> = {}) => ({
  el: compositionOf(tree)?.layer ?? { id: '', tag: 'Composition', attrs: {}, children: [] },
  renamed,
});

/** The layers of a tree, wherever they are in it. */
const layersIn = (els: TsxEl[]): TsxEl[] => els.flatMap((e) => (e.tag === 'Layer' ? [e, ...layersIn(e.children)] : layersIn(e.children)));

/** One edit of one layer's nodes, written to the file (printed canonically) when node-edits takes it; refused, with
 * why, when it does not, and the file is left as it was. The composition's graph.json, when it has one, follows in the
 * same write (N7): a deleted node's place is dropped, a renamed one keeps its place under its new id, a new one gets
 * a place. */
export function writeTsxNodes(
  dir: string,
  rel: string,
  layerId: string | null,
  e: NodeEdit,
  at?: Record<string, { x: number; y: number }>,
): { path: string; tree: TsxTree; text: string; lines: TsxLines[]; places: GraphFile | null; placesWhy?: string } {
  const named = e.edit === 'rename' ? { [e.node]: e.to } : {};
  return writeLayer(
    dir,
    rel,
    layerId,
    (layer, tree) => (layerId === null ? editTop(layer, e) : apply(layer, e, tree)),
    layerId === null ? {} : { [layerId]: named },
    layerId === null ? named : {},
    at,
    e.edit === 'add',
  );
}

/** One write of one layer (or, with no layer, of what is written straight in the composition), by `write`, which
 * answers the layer after it or why it is refused: printed to the file, and the composition's graph.json, when it has
 * one, following in the same write (`renamed` says which nodes are called anew, by layer; `topRenamed`, which of the
 * composition's own). Refused: the file as it was. */
export function writeLayer(
  dir: string,
  rel: string,
  layerId: string | null,
  write: (layer: TsxEl, tree: TsxTree) => Written,
  renamed: Record<string, Record<string, string>> = {},
  topRenamed: Record<string, string> = {},
  at?: Record<string, { x: number; y: number }>,
  allowText = false,
): { path: string; tree: TsxTree; text: string; lines: TsxLines[]; places: GraphFile | null; placesWhy?: string } {
  const { path: p, tree, places, placesWhy } = readTsx(dir, rel);
  // no layer: what is written straight in the composition, its notes and markers
  const found = layerId === null ? compositionOf(tree) : layerOf(tree, layerId, allowText);
  if (!found) throw new Error(layerId === null ? `${p} has no <Composition>` : `${p} has no <Layer> "${layerId}"`);
  const w = write(found.layer, tree);
  if (!w.ok) throw refused(w);
  const next = found.put(w.layer);
  const text = printTree(next);
  // read back before it is written: a tree the format cannot read is refused and the file left as it was
  const lines = tsxLines(text);
  if (at && placesWhy) throw new Error(placesWhy);
  const kept = places && keepPlaces(places, layersIn(next.root), renamed, undefined, topOf(next, topRenamed));
  const placed = at ? placeNodes(kept ?? emptyFile(), w.layer, at) : kept;
  writeFileAtomic(path.join(dir, p), text);
  if (placed && JSON.stringify(placed) !== JSON.stringify(places)) writePlaces(dir, p, placed);
  return { path: p, tree: next, text, lines, places: placed, ...(placesWhy ? { placesWhy } : {}) };
}

// Validate the final pair, not the intermediate states of a multi-attribute mode switch.
function checkOrientation(tree: TsxTree, element: string, attr: string) {
  if (attr !== 'orient' && attr !== 'target') return;
  const found = findElement(tree, element);
  if ('why' in found || found.el.tag !== 'Camera') return;
  const { orient, target } = found.el.attrs;
  if (orient !== undefined && target !== undefined) throw new Error('Remove target to follow the path or remove orient to aim at the target.');
  if (orient !== undefined && orient !== '"path"') throw new Error('Camera orient must be "path" or removed.');
}

/** set_tsx_attr: one attribute of any element (core/tsx-attr.ts), written to the file printed canonically; refused,
 * with why, and the file left as it was, when it cannot be. The graph view's places do not change: no node is added,
 * renamed or deleted. */
export function writeTsxAttr(
  dir: string,
  rel: string,
  element: string,
  attr: string,
  value: string | null,
): { path: string; tree: TsxTree; text: string; lines: TsxLines[]; places: GraphFile | null; placesWhy?: string } {
  return prepareTsxAttr(dir, rel, element, attr, value).write();
}

/** set_tsx_attr worked out and not yet written: the text it would write, checked by the caller first (a refusal leaves
 * the file as it was). */
export function prepareTsxAttr(dir: string, rel: string, element: string, attr: string, value: string | null) {
  const { path: p, tree, places, placesWhy } = readTsx(dir, rel);
  const w = setAttr(tree, element, attr, value);
  if (!w.ok) throw refused(w);
  checkOrientation(w.tree, element, attr);
  const text = printTree(w.tree);
  return {
    path: p,
    text,
    write() {
      const lines = tsxLines(text);
      writeFileAtomic(path.join(dir, p), text);
      return { path: p, tree: w.tree, text, lines, places, ...(placesWhy ? { placesWhy } : {}) };
    },
  };
}

type AttrSet = { element: string; attr: string; value: string | null };

/** set_tsx_attrs: several attributes, of one element or several (the same move of several picked layers), each as
 * set_tsx_attr takes it and applied in turn, written to the file once; one refused refuses them all, with its why, and
 * the file is left as it was. */
export function writeTsxAttrs(dir: string, rel: string, sets: AttrSet[]) {
  return prepareTsxAttrs(dir, rel, () => sets).write();
}

/** Derive the changes from the file being edited. A caller checking the proposed text asynchronously
 * must still be writing the same version it read. */
export function prepareTsxAttrs(dir: string, rel: string, changes: (tree: TsxTree, base: string) => AttrSet[]) {
  const { path: p, tree, text: base, places, placesWhy } = readTsx(dir, rel);
  const sets = changes(tree, base);
  if (!sets.length) throw new Error('set_tsx_attrs needs at least one attribute in sets');
  let now = tree;
  for (const x of sets) {
    const w = setAttr(now, x.element, x.attr, x.value);
    if (!w.ok) throw refused({ ...w, why: `${x.element}.${x.attr}: ${w.why}` });
    now = w.tree;
  }
  for (const x of sets) checkOrientation(now, x.element, x.attr);
  const text = printTree(now);
  const lines = tsxLines(text);
  return {
    path: p,
    text,
    write() {
      const file = path.join(dir, p);
      if (fs.readFileSync(file, 'utf8') !== base) throw new Error(`${p} changed during the edit. Read it again.`);
      writeFileAtomic(file, text);
      return { path: p, tree: now, text, lines, places, ...(placesWhy ? { placesWhy } : {}) };
    },
  };
}

/** edit_tsx: one edit of the file's elements (core/tsx-edits.ts: an attribute, an element added, deleted, moved or
 * renamed), printed back canonically; refused with why, and the file left as it was. The graph view's places follow
 * the elements that are still there. */
export function editTsx(
  dir: string,
  rel: string,
  e: TsxEdit,
): { path: string; tree: TsxTree; text: string; lines: TsxLines[]; places: GraphFile | null; placesWhy?: string } {
  const w = editTree(readTsx(dir, rel).tree, e);
  if (!w.ok) throw refused(w);
  return writeTsxTree(dir, rel, w.tree);
}

/** A composition's new tree printed back canonically, and the graph view's places kept for the elements still there. */
export function writeTsxTree(
  dir: string,
  rel: string,
  tree: TsxTree,
): { path: string; tree: TsxTree; text: string; lines: TsxLines[]; places: GraphFile | null; placesWhy?: string } {
  const at = checked(dir, rel);
  const { places, placesWhy } = readPlaces(dir, at);
  const text = printTree(tree);
  const lines = tsxLines(text);
  writeFileAtomic(path.join(dir, at), text);
  if (!places) return { path: at, tree, text, lines, places, ...(placesWhy ? { placesWhy } : {}) };
  const kept = keepPlaces(places, layersIn(tree.root), {}, undefined, topOf(tree));
  if (JSON.stringify(kept) !== JSON.stringify(places)) writePlaces(dir, at, kept);
  return { path: at, tree, text, lines, places: kept };
}

/** place_nodes: boxes put where they were let go (`at`, by node id; with no layer, the composition's own children:
 * its layers' boxes, notes, sections and markers, kept under graph.json's `composition`) and a frame drawn, moved with the boxes in it,
 * resized, renamed or deleted (`frame`, one edit or a list applied in turn after `at`), in one write of the composition's graph.json only: no frame of the picture
 * changes. A layer the file does not have, or a graph.json that cannot be read, is refused with why. */
export function placeTsxNodes(
  dir: string,
  rel: string,
  layerId: string | null,
  edit: { at?: Record<string, { x: number; y: number }>; frame?: FrameEdit | FrameEdit[] },
): { path: string; places: GraphFile } {
  const { path: p, tree, places, placesWhy } = readTsx(dir, rel);
  if (placesWhy) throw new Error(placesWhy);
  const found = layerId === null ? compositionOf(tree) : layerOf(tree, layerId);
  if (!found) throw new Error(layerId === null ? `${p} has no <Composition>` : `${p} has no <Layer> "${layerId}"`);
  if (!edit.at && !edit.frame) throw new Error('place_nodes needs at (boxes by node id) or frame (a frame edit)');
  let f = places ?? emptyFile();
  if (edit.at) f = placeNodes(f, found.layer, edit.at);
  // boxes first, then each frame edit in turn (a layout puts every box and fits every group in one write)
  for (const e of edit.frame === undefined ? [] : Array.isArray(edit.frame) ? edit.frame : [edit.frame]) f = editFrame(f, layerId, e);
  writePlaces(dir, p, f);
  return { path: p, places: f };
}
