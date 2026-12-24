// Run by hand (#2047): 20 and 50 copies over a weak network, five per account, and a long session. One process,
// one in-memory room, no Hub and no production account (test/live-weak-session.ts). Each prints what it measured:
// answer times, recovery after the network calms, the network's backlog and the process's peak memory.
//   node --import ./test/home.ts --test test/live-sync-weak-scale.test.ts
//   WEAK_SCALE=50 WEAK_SEEDS=5 node --import ./test/home.ts --test test/live-sync-weak-scale.test.ts
//   WEAK_SCALE=10 WEAK_MINUTES=1440 node --import ./test/home.ts --test --test-timeout=0 test/live-sync-weak-scale.test.ts
// WEAK_MINUTES keeps adding rounds (each ending calm and checked) until that many minutes passed: 1440 is 24 hours of
// real time. A failure prints the WEAK_SEED=… line that replays it.
import { test } from 'node:test';
import { virtualClock } from './live-room.ts';
import { weakSession } from './live-weak-session.ts';

// WEAK_CLOCK=1: the network's waits take no real time, so an hour of storm runs in minutes and a seed replays
if (process.env.WEAK_CLOCK) virtualClock();

const first = Number(process.env.WEAK_SEED || (process.env.WEAK_FROM ?? 1));
const count = process.env.WEAK_SEED ? 1 : Number(process.env.WEAK_SEEDS ?? 1);
const sizes = process.env.WEAK_SCALE ? process.env.WEAK_SCALE.split(',').map(Number) : process.env.WEAK_COPIES ? [Number(process.env.WEAK_COPIES)] : [20, 50];
const steps = Number(process.env.WEAK_STEPS ?? 80);
const rounds = Number(process.env.WEAK_ROUNDS ?? 3);
const minutes = process.env.WEAK_MINUTES ? Number(process.env.WEAK_MINUTES) : undefined;
const keep = process.env.WEAK_KEEP ? Number(process.env.WEAK_KEEP) : undefined;

for (const copies of sizes)
  for (let seed = first; seed < first + count; seed++)
    test(`weak network, ${copies} copies, WEAK_SEED=${seed}${minutes ? `, ${minutes} min` : ''}: every copy and a cold join end with the room's project`, async (t) => {
      const report = await weakSession({
        seed,
        copies,
        perAccount: 5,
        steps,
        rounds,
        minutes,
        keep: keep ?? (seed % 2 ? undefined : 8),
        file: 'test/live-sync-weak-scale.test.ts',
      });
      t.diagnostic(JSON.stringify(report));
    });
