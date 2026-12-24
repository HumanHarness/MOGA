// Whose a file written without an operation is, when MOGA saw it written (docs/decisions/shared-serve.md#whose): a Studio
// chat's agent uses its own file tools, and its turn sees each call. An agent outside MOGA is never named: MOGA sees
// only the file change. The watch may record a write before the turn names it, and the log is only ever added to, so a
// name given after is a line of its own that points at the commit; reading the log puts the two together
// (core/history.ts named).
import path from 'node:path';
import type { Author } from '../core/history.ts';
import { checkpoint, commits, exclusive, get, hash, head, newId, record, write } from './history.ts';
import { readOrNull } from './history-aside.ts';
import { keeps } from './history-files.ts';
import type { Project } from './project.ts';

/** What nameChanges did: the versions that are now the author's, their files, and those it could not name, with why. */
export type Named = { commits: string[]; files: string[]; refused: { file: string; why: string }[] };
/** A chat's agent was seen writing these files (relative to the project) with its own tools: what of them is not recorded
 * yet is recorded as its own, and what was recorded as made outside is put to its name, if the file still holds that
 * content. Another's change is never taken. Under the project's lock. */
export function nameChanges(p: Project, author: Author, files: string[]): Promise<Named> {
  return exclusive(p, () => {
    if (!head(p)) checkpoint(p);
    const who = { author, op: 'files', message: '用自己的工具改了文件' };
    const out: Named = { commits: [], files: [], refused: [] };
    const bodies = new Map([...new Set(files)].filter((f) => keeps(p, f)).map((f) => [f, readOrNull(path.join(p.dir, f))]));
    const tree = head(p)!.tree;
    const now = new Map([...bodies].map(([f, b]) => [f, b && hash(b)]));
    const only = new Map([...bodies].filter(([f]) => now.get(f) !== (tree[f] ?? null)));
    const list = commits(p).reverse();
    const claims = new Map<string, string[]>();
    for (const f of new Set(files)) {
      if (only.has(f)) continue;
      const c = list.find((x) => x.changes.some((y) => y.path === f));
      if (!now.has(f)) out.refused.push({ file: f, why: 'not a file the history keeps' });
      else if (!c) out.refused.push({ file: f, why: 'never changed' });
      else if (sameAuthor(c.author, author)) out.files.push(f);
      else if (c.op !== 'outside' || c.synced) out.refused.push({ file: f, why: 'its last change is another’s' });
      else claims.set(c.id, [...(claims.get(c.id) ?? []), f]);
    }
    for (const [id, claimed] of claims) {
      const c = get(p, id);
      const n = write(p, {
        ...who,
        id: newId(),
        parent: head(p)!.id,
        at: new Date().toISOString(),
        changes: [],
        tree: head(p)!.tree,
        names: { commit: id, files: claimed },
      });
      // a commit named whole keeps its id; one named in part gives those files a version of their own
      out.commits.push(c.changes.every((x) => claimed.includes(x.path)) ? id : n.id);
      out.files.push(...claimed);
    }
    const made = only.size ? record(p, who, undefined, undefined, only) : null;
    if (made) out.commits.push(made.id);
    out.files.push(...only.keys());
    return out;
  });
}
const sameAuthor = (a: Author, b: Author) => a.kind === 'agent' && b.kind === 'agent' && !!b.by && a.by?.chat === b.by.chat && a.by.message === b.by.message;
