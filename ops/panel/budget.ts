/** One QuickJS call at a time in the panel process. All clocks read milliseconds. */
export function panelBudget(cpu: () => number, elapsed?: () => number) {
  let until = 0;
  let late = false;
  if (!elapsed) {
    return {
      start(ms: number) {
        late = false;
        until = cpu() + ms;
      },
      interrupt: () => (late ||= cpu() > until),
      interrupted: () => late,
    };
  }

  // On Windows one thread CPU tick can exceed a whole call's budget. A single thread
  // cannot have run longer than elapsed time, and time off the CPU alone costs nothing.
  let wallUntil = 0;
  return {
    start(ms: number) {
      late = false;
      wallUntil = elapsed() + ms;
      until = cpu() + ms;
    },
    interrupt: () => (late ||= cpu() > until && elapsed() > wallUntil),
    interrupted: () => late,
  };
}
