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
};

export type ListedCommit = Omit<Commit, 'tree'>;

/** A picture in an ordered Studio comparison. A branch always names a retained version. Only a working composition can be 'now'. */
export type ComparisonSource = { composition: string; branch?: string; version: string; title?: string };
