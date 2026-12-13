// FR1.11. A direction retains explicit versions. Following a commit's parents instead would also
// include work on other directions, since the project has one shared edit history.
import fs from 'node:fs';
import path from 'node:path';
import * as history from './history.ts';
import { Library } from './library.ts';
import type { Project } from './project.ts';
import { writeFileAtomic } from './write-atomic.ts';

type Version = { commit: string; feedback_id?: string };
type Target = { path: string; direction: string; commit: string };
type Edit =
  | (Target & { action: 'fork'; intent: string; source?: string })
  | (Target & { action: 'save'; expected: string; feedback_id?: string })
  | (Target & { action: 'choose'; feedback_id?: string });
type Direction = {
  path: string;
  direction: string;
  intent: string;
  source?: string;
  versions: Version[];
};
type Book = { directions: Map<string, Direction>; choice: (Target & Version) | null };

const file = (p: Project) => path.join(p.dir, 'history', 'directions.jsonl');
const head = (d: Direction) => d.versions.at(-1)!.commit;
const summary = (d: Direction) => ({ ...d, base: d.versions[0].commit, head: head(d) });

function retained(d: Direction | undefined, name: string, commit: string) {
  if (!d?.versions.some((v) => v.commit === commit)) throw new Error(`Direction "${name}" does not retain commit ${commit}`);
}

function apply(book: Book, edit: Edit) {
  const { path, direction, commit } = edit;
  const d = book.directions.get(direction);
  if (edit.action === 'fork') {
    if (d) throw new Error(`Direction "${direction}" already exists`);
    const { source, intent } = edit;
    if (source) retained(book.directions.get(source), source, commit);
    const next = { path, direction, intent, ...(source ? { source } : {}), versions: [{ commit }] };
    book.directions.set(direction, next);
    return summary(next);
  }
  if (!d) throw new Error(`Unknown direction "${direction}"`);
  const version = { commit, ...(edit.feedback_id ? { feedback_id: edit.feedback_id } : {}) };
  if (edit.action === 'save') {
    if (head(d) !== edit.expected) throw new Error(`Direction "${direction}" moved to ${head(d)}. Read list_directions before saving again.`);
    if (d.versions.some((v) => v.commit === commit)) throw new Error(`Already retained. To continue from ${commit}, use fork_direction.`);
    d.versions.push(version);
    return summary(d);
  }
  if (edit.action !== 'choose') throw new Error('Unreadable direction record');
  retained(d, direction, commit);
  book.choice = { path, direction, ...version };
  return book.choice;
}

function read(p: Project, path: string) {
  const f = file(p);
  const log = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
  const book: Book = { directions: new Map(), choice: null };
  for (const line of log.split('\n')) {
    if (!line) continue;
    const edit: Edit = JSON.parse(line);
    if (edit.path === path) apply(book, edit);
  }
  return { log, book };
}

export function listDirections(p: Project, path: string) {
  const { book } = read(p, path);
  return { directions: Array.from(book.directions.values(), summary), choice: book.choice };
}

/** Serialise the read, stale-head check and write with other project operations, even across processes.
 * Only a recorded version can be kept. Never substitute working files for an untracked TSX file. */
export function editDirection(p: Project, edit: Edit) {
  return history.exclusive(p, () => {
    const { path, commit } = edit;
    const c = history.get(p, commit);
    if (c.id !== commit) throw new Error('Supply the full commit id from history');
    if (!c.tree[path] || path.endsWith('.graph.json')) throw new Error(`No tracked composition "${path}" in commit ${commit}`);
    history.show(p, commit, path);
    // Feedback has its own sharing policy. Keep its id, never a copy of what the person said.
    if (edit.action !== 'fork' && edit.feedback_id) {
      const e = new Library(p).example(edit.feedback_id);
      const composition = path.slice('compositions/'.length, path.lastIndexOf('.'));
      if (e.composition !== composition) throw new Error('Feedback belongs to another composition');
    }
    const { log, book } = read(p, path);
    const previous = book.choice;
    const result = apply(book, edit);
    if (edit.action === 'choose' && previous?.direction === edit.direction && previous.commit === edit.commit && previous.feedback_id === edit.feedback_id)
      return result;
    writeFileAtomic(file(p), log + JSON.stringify(edit) + '\n');
    return result;
  });
}
