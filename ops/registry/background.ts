// Work kept after an operation answers: a mark's clip, a note's frames. Rendered once the feedback is saved, so leaving
// it stays instant; tests and a CLI run that should not exit early wait for it.
const jobs = new Set<Promise<void>>();

/** Runs job after the answer; a failure is logged, never thrown at the person who already got their answer. */
export function keeping(what: string, job: () => Promise<void>) {
  const p = job().catch((err) => console.error(`${what} failed: ${err instanceof Error ? err.message : err}`));
  jobs.add(p);
  void p.finally(() => jobs.delete(p));
}

/** How many clips and frames are being kept now (tests check none is left running). */
export const keptJobs = (): number => jobs.size;

/** Resolves when every clip and frame being kept has been written. */
export const clipsSettled = () => Promise.allSettled(jobs).then(() => undefined);
