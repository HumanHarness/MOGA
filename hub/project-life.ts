// A cloud project's life on the Hub (docs/decisions/sync.md#delete), one state machine checked against its table, as an
// organization's is (org-life.ts). formal/delete/Delete.tla model-checks it with the copies that have the project open:
// nothing is linked under a project after its space let go of it, nobody is in the room of a deleted project, and its
// room's storage is empty once the row is gone.
//
//   live ──the owner deletes it──▶ deleting ──room purged, space let go──▶ gone
//                                    │ ▲
//                                    └─┘ resumed (the owner again, or the daily cron)
//
// deleting is the projects row with deleting_at set: every read, save, upload and room hello takes it as gone, so no
// copy writes to it while it is let go. The steps, in order, each one safe to run again:
//   1. mark the row (deleting_at)                    a link (keepRoomBytes) and a hello read it and stop
//   2. purge the room, in its turn (Room.turn)       a message already reading the project ends first; then every
//                                                    socket closes with "deleted" and the storage is emptied
//   3. let go of r:<project> and its snapshots       at once (drop), so its bytes leave the quota; the sweep takes the
//                                                    chunks nothing else holds
//   4. delete the row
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
/** A projects row's state: no row is gone. */
export const lifeOf = (row: { deleting_at?: unknown } | null | undefined): ProjectLife => (!row ? 'gone' : row.deleting_at ? 'deleting' : 'live');
/** How long a deletion may sit half done before the daily cron carries it on (one still running is left alone). */
export const RESUME_AFTER_MS = 10 * 60_000;
/** The close code and words a room says to its copies when its project is deleted (the copy keeps its folder). */
export const DELETED = { code: 4410, error: PROJECT_DELETED } as const;
