// Keep the old order on smaller machines. The two test suites use six and three workers,
// and the UI drives another Chromium. Leave room for the browsers and their renderers.
export const parallelChecks = (cpus: number, memory: number) => cpus >= 10 && memory >= 12 * 1024 ** 3;
export type CheckLane = 'fast' | 'render' | 'pixels' | 'ui';

/** Finish shared setup before starting any lane. Stop scheduling after a failure,
 * and drain running checks before their reports are removed. */
export async function runChecks<T extends { lane?: CheckLane }>(
  steps: readonly T[],
  parallel: boolean,
  check: (step: T) => Promise<number>,
  interrupted: () => boolean,
): Promise<number> {
  let failure = 0;
  async function series(group: readonly T[]) {
    for (const step of group) {
      if (failure || interrupted()) return;
      const code = await check(step);
      if (code) failure ||= code;
    }
  }
  if (!parallel) await series(steps);
  else {
    await series(steps.filter((step) => !step.lane));
    const lanes = new Set(steps.map((step) => step.lane).filter(Boolean));
    await Promise.all([...lanes].map((lane) => series(steps.filter((step) => step.lane === lane))));
  }
  return interrupted() ? 130 : failure;
}

// One long pixel walk occupies a worker for almost the whole run. Give it one
// of the three render workers so scene CI can follow the other files immediately.
export function renderGroups(files: string[], parallel: boolean) {
  const pixels = (file: string) => parallel && file === 'test/monkey-pixels.test.ts';
  return { render: files.filter((file) => !pixels(file)), pixels: files.filter(pixels) };
}
