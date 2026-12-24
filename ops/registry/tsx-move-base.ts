// A delayed move may cross edits elsewhere. Compare the inputs to the same edit on both versions,
// including clips the move would displace in either one (docs/decisions/timeline.md §5).
import { coded, refused } from '../../core/error-code.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { planTrackMove } from '../../core/tsx-clip-edit.ts';
import { windowOf } from '../../core/tsx-time.ts';
import { fpsOf, isTrackTree, lanes } from '../../core/tsx-tracks.ts';
import type { TsxTree } from '../../core/tsx-tree.ts';
import * as history from '../history.ts';
import type { Project } from '../project.ts';
import { parseTsx } from '../tsx-parse.ts';
import type { TsxTimelineInput } from './tsx-timeline.ts';

export type MoveInput = TsxTimelineInput & { elements: string[]; by: number; base?: string; own?: string[] };

// Follow a rename back to the gesture. A new file at the old path must never inherit its moves,
// even when the replacement has exactly the same clips.
function pathAt(project: Project, rel: string, base: string) {
  // History skips damaged log lines. A readable earlier entry alone cannot prove continuity.
  let expected = history.head(project)?.id;
  for (const commit of history.commitsAfter(project, base).reverse()) {
    if (commit.id !== expected) return null;
    expected = commit.parent ?? undefined;
    if (!commit.changes.some((c) => c.path === rel && c.before === null)) continue;
    const files = commit.changes.filter((c) => /^compositions\/.+\.tsx$/.test(c.path));
    const added = files.filter((c) => c.before === null);
    const removed = files.filter((c) => c.after === null);
    if (added.length !== 1 || removed.length !== 1 || (commit.op !== 'rename' && removed[0]!.before !== added[0]!.after)) return null;
    rel = removed[0]!.path;
  }
  return expected === base ? rel : null;
}

function reads(tree: TsxTree, input: MoveInput) {
  if (!isTrackTree(tree)) {
    const layers = input.elements.map((name) => {
      const f = findElement(tree, name);
      if ('why' in f) throw refused(f);
      const time = windowOf(tree, f.path);
      if ('why' in time) throw refused(time);
      return [f.path.slice(1), f.el, time];
    });
    return [fpsOf(tree), 'layers', layers];
  }
  // Reuse the planner's actual splice, split, overwrite and sync rules. Even a clip shifted out
  // and back into place is read. Newly generated split ids are not inputs.
  const plan = planTrackMove(tree, input);
  const used = new Set([...plan.ids, ...plan.changed, ...plan.removed]);
  const tracks = lanes(tree);
  const clips = tracks.flatMap((lane) => lane.clips.filter((c) => used.has(c.id))).sort((a, b) => a.id.localeCompare(b.id));
  // A replacement can keep the same id and clock. Compare every affected input subtree,
  // including what a cut would duplicate and what an overwrite would erase.
  const inputs = tree.root[0]!.children.filter((t) => t.tag === 'Track')
    .flatMap((t) => t.children.filter((c) => used.has(c.id)))
    .sort((a, b) => a.id.localeCompare(b.id));
  const existing = new Set(clips.map((c) => c.id));
  const landed = lanes(plan.tree)
    .flatMap((lane) => lane.clips.filter((c) => existing.has(c.id)))
    .sort((a, b) => a.id.localeCompare(b.id));
  const slot = input.new_track;
  const beside = slot === undefined ? null : [tracks[slot - 1]?.id, tracks[slot]?.id];
  return [fpsOf(tree), 'tracks', beside, clips, inputs, landed];
}

export function checkMoveBase(project: Project, rel: string, current: { tree: TsxTree; text: string }, input: MoveInput) {
  const { base, own } = input;
  if (base === undefined) return;
  if (own?.length) return checkOthers(project, rel, base, own, input);
  try {
    // History also accepts prefixes for interactive lookups. A gesture supplies the exact version.
    if (history.get(project, base).id === base) {
      const path = history.head(project)?.id === base ? rel : pathAt(project, rel, base);
      if (path) {
        const text = history.show(project, base, path) as string;
        if (text === current.text) return;
        const before = parseTsx(text);
        if (JSON.stringify(reads(before, input)) === JSON.stringify(reads(current.tree, input))) return;
      }
    }
  } catch {
    // An unreadable version or an edit no longer possible cannot establish the same reads.
  }
  throw coded('timeline/changed', { composition: rel }, `${rel} changed since ${base}: read it again and redo the move`);
}

/** With the caller's `own` commits named, as a second drag let go before the panel has read its first one's version
 * (#2457): the move was worked out on what was drawn, which had those, so only the stretches of history between them
 * that others made are compared, each as the same move read before and after it. Their file is the one at `rel` now: a
 * rename among them is someone else's change, and refused as one. */
function checkOthers(project: Project, rel: string, base: string, own: string[], input: MoveInput) {
  try {
    if (history.get(project, base).id === base) {
      const at = (version: string) => history.show(project, version, rel) as string;
      const same = history.othersSince(project, base, own).every(([from, to]) => {
        const [before, after] = [at(from), at(to)];
        return before === after || JSON.stringify(reads(parseTsx(before), input)) === JSON.stringify(reads(parseTsx(after), input));
      });
      if (same) return;
    }
  } catch {
    // an unreadable version or an edit no longer possible cannot establish the same reads
  }
  throw coded('timeline/changed', { composition: rel }, `${rel} changed since ${base}: read it again and redo the move`);
}
