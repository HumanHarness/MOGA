import path from 'node:path';
import { coded } from '../../core/error-code.ts';
import type { Change, Commit } from '../../core/history.ts';
import { commits, hash, head } from '../history.ts';
import { readOrNull } from '../history-aside.ts';
import type { Operation } from '../operation.ts';
import type { Project } from '../project.ts';
import { partsFolder, tsxFiles } from '../tsx-files.ts';

const isComposition = (path: string) => /^compositions\/.+\.tsx$/.test(path);

/** The compositions there are, each path's origin, and for a path that lost its composition the commit that took it. */
type Lives = { ids: Map<string, string>; ended: Map<string, string> };
const cached = new WeakMap<Commit, Lives>();

/** The film among these files: the one the others are parts of (ops/tsx-files.ts). */
const filmOf = (files: Change[]) => files.find((x) => files.every((y) => y === x || y.path.startsWith(`${partsFolder(x.path)}/`)));

/** The files a change adds take their origins. A file moved keeps its own, and a film's parts keep theirs with it: an
 * explicit rename can rewrite the root id. Any other starts a life of its path, named by what ended the last one there
 * and never by the commit that adds it: a file written outside MOGA is read before any commit has it, and is the same
 * composition once one does. */
function apply({ ids, ended }: Lives, changes: Change[], op: string | null, commit: string | null) {
  const removed = changes.filter((x) => isComposition(x.path) && x.after === null);
  const added = changes.filter((x) => isComposition(x.path) && x.before === null);
  const started = (path: string) => (ended.get(path) ?? 'start') + ':' + path;
  const from = filmOf(removed);
  const to = filmOf(added);
  const moved = new Map<string, string>();
  if (from && to && (op === 'rename' || (removed.length === 1 && added.length === 1 && from.before === to.after)))
    for (const { path } of removed)
      moved.set(path === from.path ? to.path : partsFolder(to.path) + path.slice(partsFolder(from.path).length), ids.get(path) ?? started(path));
  for (const x of removed) {
    ids.delete(x.path);
    if (commit) ended.set(x.path, commit);
  }
  for (const x of added) ids.set(x.path, moved.get(x.path) ?? started(x.path));
}

/** The compositions of this copy's history, as its last commit has them. */
function recorded(project: Project): Lives {
  const last = head(project);
  const known = last && cached.get(last);
  if (known) return known;
  const lives: Lives = { ids: new Map(), ended: new Map() };
  for (const c of commits(project)) apply(lives, c.changes, c.op, c.id);
  if (last) cached.set(last, lives);
  return lives;
}

/** Each TSX composition's origin as the files are now, with what no commit has yet. */
function origins(project: Project): Map<string, string> {
  const lives = recorded(project);
  const tree = head(project)?.tree ?? {};
  const now = new Set(tsxFiles(project.dir));
  const removed = Object.keys(tree).filter((f) => isComposition(f) && !now.has(f));
  const added = [...now].filter((f) => !tree[f]);
  if (!removed.length && !added.length) return lives.ids;
  // only one file gone and one come can be a move, told by its bytes
  const after = (f: string) => {
    const body = removed.length === 1 && added.length === 1 ? readOrNull(path.join(project.dir, f)) : null;
    return body ? hash(body) : '';
  };
  const ids = new Map(lives.ids);
  const changes = [...removed.map((f) => ({ path: f, before: tree[f]!, after: null })), ...added.map((f) => ({ path: f, before: null, after: after(f) }))];
  apply({ ids, ended: lives.ended }, changes, null, null);
  return ids;
}

export function tsxOrigin(project: Project, file: string) {
  return origins(project).get(file) ?? 'start:' + file;
}

/** The origin of every file in TSX by its path: the compositions' and their parts', which open in tabs of their own too. */
export function tsxOrigins(project: Project) {
  const ids = origins(project);
  return Object.fromEntries(tsxFiles(project.dir).map((file) => [file, ids.get(file) ?? 'start:' + file]));
}

const edits = new Set([
  'read_tsx',
  'move_elements',
  'set_parent',
  'apply_take',
  'link_value',
  'bake_control',
  'bake_expression',
  'convert_text',
  'apply_tool_console',
  'apply_tool_gesture',
  'set_tsx_attrs',
  'set_tsx_attr',
  'write_tsx_nodes',
  'place_nodes',
]);

/** Only unwrap for operations that check the guard inside the project lock. */
export function guardedInput(name: string, input: unknown) {
  if (edits.has(name) && name !== 'read_tsx' && input && typeof input === 'object' && 'tsxEdit' in input) {
    const edit = input.tsxEdit;
    if (!edit || typeof edit !== 'object' || !('ifOrigin' in edit) || typeof edit.ifOrigin !== 'string' || !edit.ifOrigin.trim())
      throw coded('tsx/identity', {}, 'Cannot confirm the composition. Update Studio and the Host, then reopen the composition.');
    return edit;
  }
  return input;
}

/** Checked inside the same project lock as the edit, including edits already on the wire at rename time. */
export function guardOrigin(op: Operation): Operation {
  if (!edits.has(op.name)) return op;
  const ifOrigin = { type: 'string', description: 'Only edit the TSX composition with this origin from info.tsxOrigins.' };
  return {
    ...op,
    input: { ...op.input, properties: { ...op.input.properties, ifOrigin } },
    run(ctx, { ifOrigin, ...input }, prepared) {
      if (op.name !== 'read_tsx' && op.name !== 'move_elements' && ctx.surface === 'http' && !ctx.by && !ctx.client && !ifOrigin)
        throw coded('tsx/identity', {}, 'Cannot confirm the composition. Update Studio and the Host, then reopen the composition.');
      if (ifOrigin !== undefined) {
        const path =
          (op.name === 'move_elements' ? undefined : input.path) ??
          (isComposition(input.composition) ? input.composition : 'compositions/' + input.composition + '.tsx');
        if (tsxOrigin(ctx.project, path) !== ifOrigin) throw coded('timeline/changed', {}, 'The composition at this path changed. Reopen it before editing.');
      }
      return op.run(ctx, input, prepared);
    },
  };
}
