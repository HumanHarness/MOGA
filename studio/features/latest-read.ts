// Reads of one thing that overlap (a store refresh, a TSX write, a change heard): only the newest shows what it read, and
// one it superseded is done when the newest is, so whoever waits to drop a draft never drops it over older data. Kept free
// of the UI (test/panel-handoff.test.ts).
export function latestRead() {
  let latest = 0;
  let done: Promise<void> = Promise.resolve();
  let landings: { after: number; run: () => void; values: boolean }[] = [];
  const at = (n: number) => () => n === latest;
  return {
    /** Starts a read, now the newest; `newest` says whether it still is. */
    read(run: (newest: () => boolean) => Promise<void>): Promise<void> {
      const newest = at(++latest);
      done = run(newest).then(() => (newest() ? undefined : done));
      return done;
    },
    /** Whether the read that is the newest now still is, for a read that goes with it. */
    current: () => at(latest),
    /** A write was answered: `run` belongs with the first read sent from now on, which has it (`values`: and has to wait
     * for what is read after it). */
    afterWrite(run: () => void, values = true) {
      landings.push({ after: latest, run, values });
    },
    /** Whether the newest read has a write to land that waits for the values. */
    landing: () => landings.some((l) => l.values && l.after < latest),
    /** The newest read shows what it read: call it in the same batch. */
    land() {
      const due = landings.filter((l) => l.after < latest);
      landings = landings.filter((l) => l.after >= latest);
      for (const l of due) l.run();
    },
  };
}
