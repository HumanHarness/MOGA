// An import's job (the library's bar for a file coming in, imports.tsx) as a state machine: its states and where each
// may go, checked on every move (core/machine.ts), so a late event (a download's "done" after its job ended, a
// progress tick after a cancel) cannot move a job back. docs/decisions/sync.md#project-link names it beside the
// project's other machines.
//
//   waiting ──▶ sending | downloading ⇄ retrying ──▶ saving ──▶ done
//      │             │ any of them ──▶ failed (kept, with a retry: it starts again from failed) | cancelled
import { machine, type Table } from '../../core/machine.ts';

export type JobState = 'waiting' | 'queued' | 'sending' | 'downloading' | 'retrying' | 'saving' | 'done' | 'failed' | 'cancelled';

export const JOB: Table<JobState> = {
  // its work starts: sent (a file from this computer), fetched, or written at once; too big; stopped
  waiting: ['queued', 'sending', 'downloading', 'saving', 'done', 'failed', 'cancelled'],
  // a download waiting for a connection that more urgent ones hold (ops/download.ts priority), or paused for one
  queued: ['downloading', 'retrying', 'saving', 'done', 'failed', 'cancelled'],
  sending: ['saving', 'done', 'failed', 'cancelled'],
  downloading: ['queued', 'retrying', 'saving', 'done', 'failed', 'cancelled'],
  retrying: ['queued', 'downloading', 'saving', 'done', 'failed', 'cancelled'],
  saving: ['done', 'failed', 'cancelled'],
  done: [],
  // retried: the same job starts again
  failed: ['waiting', 'queued', 'sending', 'downloading', 'retrying', 'saving', 'done', 'cancelled'],
  cancelled: [],
};
const jobMachine = machine('import job', JOB);

/** Whether a job is over: nothing moves it again. */
export const over = (s: JobState) => s === 'done' || s === 'cancelled';

/** A job's next state (of `what`, its name); staying where it is is no move. A move JOB does not have throws. */
export function moveJob(what: string, from: JobState, to: JobState): JobState {
  if (from !== to) jobMachine.move(from, to, what);
  return to;
}
