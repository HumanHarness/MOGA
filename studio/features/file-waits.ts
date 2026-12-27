// Who waits for a file to be written down (transcribe.ts `written`), told by what is heard of the jobs on it. The wait is
// on the file, not on one job: a job that failed is retried as a new one, which takes its place. A file has one job at a
// time, so the newest is the one that counts. The newest to ask about a file is the one answered. Pure:
// test/file-waits.test.ts drives it in random orders.
import type { Job } from '../../core/render-rpc.ts';

type Heard = Pick<Job, 'id' | 'started' | 'status'>;

export function fileWaits() {
  const waits = new Map<string, { job: Heard; end: (done: boolean) => void }>();
  const end = (file: string, done: boolean) => {
    const w = waits.get(file);
    waits.delete(file);
    w?.end(done);
  };
  return {
    /** Whether the file is written down, once `job` or a retry of it is done. False when one is stopped, the failure is
     * put away, or the file is asked about again. */
    ask(file: string, job: Heard): Promise<boolean> {
      end(file, false);
      return new Promise((done) => waits.set(file, { job, end: done }));
    },
    /** What was heard of a job on the file, more than once or late as it may be. */
    hear(file: string, job: Heard) {
      const w = waits.get(file);
      if (!w) return;
      if (job.started > w.job.started) w.job = job;
      if (w.job.id !== job.id || job.status === 'running' || job.status === 'failed') return;
      end(file, job.status === 'done');
    },
    /** Nobody waits for a retry of this failed job any more. */
    letGo(file: string, job: Heard) {
      if (waits.get(file)?.job.id === job.id) end(file, false);
    },
  };
}
