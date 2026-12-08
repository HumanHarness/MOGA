// A cloud project's life on the Hub (docs/decisions/sync.md#delete), one state machine checked against its table, as an
// organization's is (org-life.ts). formal/delete/Delete.tla model-checks it with the copies that have the project open
// and a save under way: nothing is linked under a project after its space let go of it, nobody is in the room of a
// deleted project, its room's storage is empty but for its record once the row is gone, and that record never says live
// again.
//
//   live ──the owner deletes it──▶ deleting ──room purged, space let go──▶ gone
//                                    │ ▲
//                                    └─┘ resumed (the owner again, or the daily cron)
//
// The life is kept in the project's room (hub/room-meta.ts), which every hello, save, media link and public link reads;
// its space's list keeps a row for it (hub/space-projects.ts). The steps, in order, each one safe to run again
// (hub/project-delete.ts, docs/decisions/sync.md#delete):
//   1. mark the room's record, in its turn           a message already reading the project ends first; then a hello,
//                                                    a save, a media link and a public link stop; its alarm is set
//   2. hide it in its spaces' lists                  not listed, not counted against the plan's limit
//   3. purge the room, in its turn (Room.turn)       every socket closes with "deleted" and the storage is emptied but
//                                                    for the record
//   4. let go of r:<project> and its snapshots       at once (drop), in every space the record names, so its bytes
//                                                    leave the quota; the sweep takes the chunks nothing holds
//   5. mark the room's record gone                   kept for good: the room refuses everyone after
//   6. drop it from its spaces' lists
// Cut off anywhere, deleting it again or the room's alarm (10 minutes after step 1) carries it on.
import { machine } from '../core/machine.ts';
import { PROJECT_DELETED } from '../core/sync-patch.ts';

export type ProjectLife = 'live' | 'deleting' | 'gone';
/** Where a cloud project may go from each state: the drawing at the top as a table. */
export const PROJECT: Record<ProjectLife, ProjectLife[]> = {
  live: ['deleting'],
  deleting: ['deleting', 'gone'],
  gone: [],
};

const projectMachine = machine('cloud project', PROJECT);
/** A project's next state; a move not in PROJECT is a bug. */
export function moveProject(from: ProjectLife, to: ProjectLife, id?: string): ProjectLife {
  projectMachine.move(from, to, id);
  return to;
}
/** A project's state from a row that says when its deletion started (deleting_at): no row is gone. */
export const lifeOf = (row: { deleting_at?: unknown } | null | undefined): ProjectLife => (!row ? 'gone' : row.deleting_at ? 'deleting' : 'live');
/** How long after a deletion starts its room's alarm carries it on, should it have stopped half way. */
export const RESUME_AFTER_MS = 10 * 60_000;
/** The close code and words a room says to its copies when its project is deleted (the copy keeps its folder). */
export const DELETED = { code: 4410, error: PROJECT_DELETED } as const;
