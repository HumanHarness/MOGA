import type { Device } from './sync-patch.ts';

/** Who made a commit: a person or an agent, through which surface; an agent in a MOGA conversation names its turn (by),
 * one outside it the program it runs in (client, e.g. claude-code) and its connection (session), so its run of commits
 * can be reviewed as one batch. */
export type Author = { kind: 'agent' | 'person'; surface?: string; by?: { chat: string; message: string }; client?: string; session?: string };
export type Change = { path: string; before: string | null; after: string | null };
export type Commit = {
  id: string;
  parent: string | null;
  at: string;
  author: Author;
  op: string;
  message: string;
  changes: Change[];
  tree: Record<string, string>;
  snapshot?: string;
  /** An undo names the commit it took back; a redo, the commit it put back. */
  undoes?: string;
  redoes?: string;
  /** A revert names the commit it took back (ops/revert.ts), which may be any commit, not only the last. */
  reverts?: string;
  /** The feedback (library example or note ids) this change answers, as the agent named it. */
  feedback?: string[];
  /** What the agent read and followed to make it (ops/refs.ts: rule:…, feedback:…, commit:…), as it named them. */
  basis?: string[];
  /** The agent's call that made it (Context.call). */
  call?: string;
  /** The device it was made on (ops/device.ts). */
  device?: Device;
  /** Made on another device and brought here by live sync (ops/live-sync.ts). */
  synced?: boolean;
  /** Paths a peer superseded even though restoring its value left the local bytes unchanged. */
  superseded?: { file: string; path: string[]; order?: true }[];
  /** Files changed outside MOGA whose content here does not parse: kept as a version, never drawn or synced. */
  broken?: string[];
  /** Changed outside MOGA while no `moga serve` was running. */
  down?: true;
  /** The outside agents connected to the project when it was changed outside MOGA: a fact, not its author. */
  beside?: { session: string; client?: string }[];
  /** A line of the log only: these files of that commit, recorded as made outside, were this author's, who said so
   * after (ops/history-names.ts). Read, the commit is shown as theirs, or in two where it named some of its files. */
  names?: { commit: string; files: string[] };
};

/** What a person has to know of the files changed outside MOGA now: those whose version does not parse, each with whether
 * it has an earlier one that does to go back to, and whether git left its lock behind, so changes are taken late
 * (ops/project-watch.ts). */
export type OutsideTrouble = { broken: { file: string; back: boolean }[]; gitLock: boolean };

export type ListedCommit = Omit<Commit, 'tree'>;

/** A picture in an ordered Studio comparison. A branch always names a retained version. Only a working composition can be 'now'. */
export type ComparisonSource = { composition: string; branch?: string; version: string; title?: string };

/** The log with its names (Commit.names) put on the commits they are about. A commit named whole is its author's; one named in part
 * becomes two, one after the other: what nobody named, as made outside, then what the author named. */
export function named(lines: Commit[]): Commit[] {
  const names = new Map<string, Commit[]>();
  for (const n of lines) if (n.names) names.set(n.names.commit, [...(names.get(n.names.commit) ?? []), n]);
  if (!names.size) return lines;
  const out: Commit[] = [];
  // a commit split in two ends in its last part: what grew from it grew from that
  const ends = new Map<string, string>();
  for (const line of lines) {
    if (line.names) continue;
    let c = line.parent && ends.has(line.parent) ? { ...line, parent: ends.get(line.parent)! } : line;
    const mine: Commit[] = [];
    for (const n of names.get(c.id) ?? []) {
      if (c.op !== 'outside') break;
      const files = new Set(n.names!.files);
      const part = c.changes.filter((x) => files.has(x.path));
      const rest = c.changes.filter((x) => !files.has(x.path));
      if (!part.length) continue;
      const as = { author: n.author, op: n.op, message: n.message, feedback: n.feedback, basis: n.basis, beside: undefined };
      if (!rest.length) {
        c = { ...c, ...as };
        break;
      }
      const tree = { ...c.tree };
      for (const x of part) {
        if (x.before) tree[x.path] = x.before;
        else delete tree[x.path];
      }
      const broken = (list: Commit['changes']) => {
        const b = c.broken?.filter((f) => list.some((x) => x.path === f));
        return b?.length ? { broken: b } : { broken: undefined };
      };
      // each later name goes before the ones already taken out: what is left is always first
      if (mine[0]) mine[0] = { ...mine[0], parent: n.id };
      mine.unshift({ ...c, ...as, id: n.id, parent: c.id, changes: part, ...broken(part) });
      c = { ...c, changes: rest, tree, ...broken(rest) };
    }
    out.push(c, ...mine);
    if (mine.length) ends.set(c.id, mine.at(-1)!.id);
  }
  return out;
}

/** The files whose last version in these commits does not parse (Commit.broken), each with that version's hash. */
export function brokenIn(list: Commit[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const c of list)
    for (const x of c.changes) {
      if (x.after && c.broken?.includes(x.path)) out.set(x.path, x.after);
      else out.delete(x.path);
    }
  return out;
}
