// Whose a change made outside MOGA was, once an agent says so (docs/decisions/shared-serve.md#whose): the `wrote` call of
// an agent connected over MCP, and the write a Studio chat's agent was seen to make. The watch records what it finds
// before anyone can name it, and the log is only ever added to, so a name given after is a line of its own that points
// at the commit; reading the log puts the two together (core/history.ts named).
import path from 'node:path';
import type { Author } from '../core/history.ts';
import { checkpoint, commits, exclusive, get, hash, head, newId, record, write } from './history.ts';
import { readOrNull } from './history-aside.ts';
import { keeps } from './history-files.ts';
import type { Project } from './project.ts';

/** What nameChanges did: the versions that are now the author's, their files, and those it could not name, with why. */
export type Named = { commits: string[]; files: string[]; refused: { file: string; why: string }[] };
/** An agent says it wrote these files (relative to the project) with its own tools: what of them is not recorded yet is
 * recorded as its own, and what was recorded as made outside since `since` (ISO; when it connected) is put to its name,
 * if the file still holds that content. Another's change is never taken. Under the project's lock. */
export function nameChanges(p: Project, author: Author, files: string[], o: { message?: string; since?: string } = {}): Promise<Named> {
  return exclusive(p, () => {
    if (!head(p)) checkpoint(p);
    const who = { author, op: 'files', message: o.message || '用自己的工具改了文件' };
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
      else if (!c || (o.since && c.at < o.since)) out.refused.push({ file: f, why: 'not changed since you connected' });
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
const sameAuthor = (a: Author, b: Author) =>
  a.kind === 'agent' && b.kind === 'agent' && (b.by ? a.by?.chat === b.by.chat && a.by.message === b.by.message : !!b.session && a.session === b.session);
