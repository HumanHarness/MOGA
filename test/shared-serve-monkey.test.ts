// SEED=2401 STEPS=400 node scripts/tests.ts fast test/shared-serve-monkey.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, DESIGN, OPS, seeded, shrink, steps, told, walk, type Guards, type Op } from './monkey/shared-serve.ts';

// The shared `moga serve` under a monkey (docs/decisions/shared-serve.md#monkey): serves started in a race, dying with
// calls in them, connections cut, agents changing project, edits through MOGA and with an agent's own tools to one file,
// notices the system does not give, files that do not parse, a git lock left behind. The machine in test/monkey/shared-serve.ts stands for the design; nothing of it is
// built. With every guard on no walk breaks a rule; with one guard off the monkey finds the rule that guard is for, and
// the walk is shrunk to the steps that matter.

const seed = Number(process.env.SEED ?? 2401);
const count = Number(process.env.STEPS ?? 400);
/** Walks tried from the seed before a guard's absence counts as unseen. */
const WALKS = 2000;

test(`the shared serve's design holds under a monkey, seed ${seed}`, () => {
  const walkOf = steps(seeded(seed), count);
  const broke = walk(DESIGN, walkOf);
  if (broke) {
    const short = shrink(DESIGN, walkOf.slice(0, broke.at + 1), broke.rule);
    assert.fail(`SEED=${seed} STEPS=${count} breaks ${broke.rule} at step ${broke.at}: ${told(short)}`);
  }
  const covered = new Set<Op>(walkOf.map(([op]) => op));
  if (!process.env.SEED && !process.env.STEPS) assert.deepEqual([...covered].sort(), [...OPS].sort());
  // every step names the action it stands for in formal/shared-serve
  for (const op of OPS) assert.ok(ACTIONS[op], op);
});

test(`the shared serve's design holds over many walks, seed ${seed}`, () => {
  for (let i = 1; i <= 200; i++) {
    const walkOf = steps(seeded(seed + i), 150);
    const broke = walk(DESIGN, walkOf);
    if (broke) {
      const short = shrink(DESIGN, walkOf.slice(0, broke.at + 1), broke.rule);
      assert.fail(`SEED=${seed + i} STEPS=150 breaks ${broke.rule} at step ${broke.at}: ${told(short)}`);
    }
  }
});

/** Each guard and the rules its absence may break. */
const WITHOUT: Record<keyof Guards, string[]> = {
  oneLock: ['OneServe'],
  byId: ['AppliedOnce'],
  commitFirst: ['Truthful'],
  perSession: ['OwnProject', 'RightProject'],
  carried: ['RightProject'],
  poll: ['Caught'],
  startLook: ['Caught'],
  settled: ['NeverHalf'],
  keepBroken: ['Caught'],
  parses: ['Sound'],
  lockBound: ['Caught'],
  oneSource: ['NeverHalf', 'Recorded', 'Sound'],
  noGuess: ['Honest'],
  compare: ['NoSilentOverwrite'],
};

for (const guard of Object.keys(WITHOUT) as (keyof Guards)[]) {
  const expected = WITHOUT[guard];
  const g: Guards = { ...DESIGN, [guard]: false };
  test(`without ${guard} the monkey finds ${expected.join(' or ')}, seed ${seed}`, () => {
    for (let i = 0; i < WALKS; i++) {
      const walkOf = steps(seeded(seed + 1000 + i), 150);
      const broke = walk(g, walkOf);
      if (!broke) continue;
      assert.ok(expected.includes(broke.rule), `SEED=${seed + 1000 + i}: without ${guard} broke ${broke.rule}`);
      const short = shrink(g, walkOf.slice(0, broke.at + 1), broke.rule);
      assert.equal(walk(g, short)?.rule, broke.rule);
      assert.ok(short.length <= 20, `the shrunk walk is still ${short.length} steps: ${told(short)}`);
      assert.equal(walk(DESIGN, short), null, `the design breaks on the same walk: ${told(short)}`);
      if (process.env.TOLD) console.log(`without ${guard}: ${broke.rule} by ${told(short)}`);
      return;
    }
    assert.fail(`${WALKS} walks from seed ${seed + 1000} never missed ${guard}`);
  });
}
