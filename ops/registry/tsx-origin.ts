import { coded } from '../../core/error-code.ts';
import type { Commit } from '../../core/history.ts';
import { commits, head } from '../history.ts';
import type { Operation } from '../operation.ts';
import type { Project } from '../project.ts';

const isComposition = (path: string) => /^compositions\/.+\.tsx$/.test(path);
const initial = (path: string) => 'start:' + path;
const cached = new WeakMap<Commit, Map<string, string>>();

/** The first appearance of each TSX composition in this copy's history. An explicit rename
 * can rewrite the root id. An unrelated addition at the old path starts another lifetime. */
function origins(project: Project) {
  const last = head(project);
  const known = last && cached.get(last);
  if (known) return known;
  const ids = new Map<string, string>();
  for (const c of commits(project)) {
    const removed = c.changes.filter((x) => isComposition(x.path) && x.after === null);
    const added = c.changes.filter((x) => isComposition(x.path) && x.before === null);
    const from = removed.length === 1 && added.length === 1 ? removed[0] : undefined;
    const moved = from && (c.op === 'rename' || from.before === added[0]?.after) ? (ids.get(from.path) ?? initial(from.path)) : undefined;
    for (const x of removed) ids.delete(x.path);
    for (const x of added) ids.set(x.path, moved ?? (c.op === 'start' ? initial(x.path) : c.id + ':' + x.path));
  }
  if (last) cached.set(last, ids);
  return ids;
}

export function tsxOrigin(project: Project, path: string) {
  return origins(project).get(path) ?? initial(path);
}

export function tsxOrigins(project: Project, names: string[]) {
  const ids = origins(project);
  return Object.fromEntries(
    names.map((name) => {
      const path = 'compositions/' + name + '.tsx';
      return [path, ids.get(path) ?? initial(path)];
    }),
  );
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
