// A failure includes the command-line replay selector, even for a failure before the first delivery.
import { test, type TestContext } from 'node:test';
import { rng } from './live-room.ts';

export function schedules(name: string, run: (seed: number, random: () => number, t: TestContext) => void | Promise<void>, defaults = 3) {
  const first = Number(process.env.SCHEDULE_SEED ?? 1);
  const count = Number(process.env.SCHEDULE_SEEDS ?? (process.env.SCHEDULE_SEED === undefined ? defaults : 1));
  if (![first, count].every((n) => Number.isSafeInteger(n) && n > 0) || first + count > 2 ** 32)
    throw new Error('SCHEDULE_SEED and SCHEDULE_SEEDS must select positive 32-bit seeds');
  for (let seed = first; seed < first + count; seed++) {
    test(`${name} (SCHEDULE_SEED=${seed})`, async (t) => {
      await run(seed, rng(seed), t);
    });
  }
}
