// Ten copies of one project, five per account (two accounts), over a weak network (#2047, test/live-weak-session.ts): delays that
// reorder what copies hear, duplicated changes, cut links and lost answers, copies offline for a while, a room restart.
// Every copy ends with the room's project, and a cold join gets it too. A failure prints its replay line; more seeds:
//   WEAK_SEEDS=20 node --import ./test/home.ts --test test/live-sync-weak.test.ts
// 20 and 50 copies and long sessions: test/live-sync-weak-scale.test.ts.
import { test } from 'node:test';
import { weakSession } from './live-weak-session.ts';

const first = Number(process.env.WEAK_SEED ?? 1);
const count = process.env.WEAK_SEED ? 1 : Number(process.env.WEAK_SEEDS ?? 2);
const copies = Number(process.env.WEAK_COPIES ?? 10);
const steps = Number(process.env.WEAK_STEPS ?? 40);
const rounds = Number(process.env.WEAK_ROUNDS ?? 2);
const keep = process.env.WEAK_KEEP ? Number(process.env.WEAK_KEEP) : undefined;

for (let seed = first; seed < first + count; seed++)
  test(`weak network, ${copies} copies, WEAK_SEED=${seed}: every copy and a cold join end with the room's project`, async (t) => {
    // seed 2 and up keep a short log, so a copy away for long gets the whole state instead of a catch-up
    const report = await weakSession({
      seed,
      copies,
      perAccount: 5,
      steps,
      rounds,
      keep: keep ?? (seed % 2 ? undefined : 8),
      file: 'test/live-sync-weak.test.ts',
    });
    t.diagnostic(JSON.stringify(report));
  });
