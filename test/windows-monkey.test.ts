// SEED=2401 STEPS=400 node scripts/tests.ts fast test/windows-monkey.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, DESIGN, OPS, seeded, shrink, steps, told, walk, type Guards, type Op } from './monkey/windows.ts';

// Several projects open in one app under a monkey (docs/decisions/frame-supply.md#windows): windows shown, minimised,
// closed or unloaded into the tray, the focus moved, playing started and stopped, frames read ahead. The machine in
// test/monkey/windows.ts stands for the design; nothing of it is built. With every guard on no walk breaks a rule; with
// one guard off the monkey finds the rule that guard is for, and the walk is shrunk to the steps that matter.

const seed = Number(process.env.SEED ?? 2401);
const count = Number(process.env.STEPS ?? 400);
/** Walks tried from the seed before a guard's absence counts as unseen. */
const WALKS = 2000;

test(`the windows' design holds under a monkey, seed ${seed}`, () => {
  const walkOf = steps(seeded(seed), count);
  const broke = walk(DESIGN, walkOf);
  if (broke) {
    const short = shrink(DESIGN, walkOf.slice(0, broke.at + 1), broke.rule);
    assert.fail(`SEED=${seed} STEPS=${count} breaks ${broke.rule} at step ${broke.at}: ${told(short)}`);
  }
  const covered = new Set<Op>(walkOf.map(([op]) => op));
  if (!process.env.SEED && !process.env.STEPS) assert.deepEqual([...covered].sort(), [...OPS].sort());
  // every step names the action it stands for in formal/frame-supply/Windows.tla
  for (const op of OPS) assert.ok(ACTIONS[op], op);
});

test(`the windows' design holds over many walks, seed ${seed}`, () => {
  for (let i = 1; i <= 500; i++) {
    const walkOf = steps(seeded(seed + i), 80);
    const broke = walk(DESIGN, walkOf);
    if (broke) {
      const short = shrink(DESIGN, walkOf.slice(0, broke.at + 1), broke.rule);
      assert.fail(`SEED=${seed + i} STEPS=80 breaks ${broke.rule} at step ${broke.at}: ${told(short)}`);
    }
  }
});

/** Each guard and the rule its absence breaks. */
const WITHOUT: Record<keyof Guards, string> = {
  floor: 'ShownKept',
  focus: 'FocusServed',
  release: 'GoneHoldsNothing',
  lazy: 'KeptUntilNeeded',
  quiet: 'MinReadsNothing',
};

for (const guard of Object.keys(WITHOUT) as (keyof Guards)[]) {
  const expected = WITHOUT[guard];
  const g: Guards = { ...DESIGN, [guard]: false };
  test(`without ${guard} the monkey finds ${expected}, seed ${seed}`, () => {
    for (let i = 0; i < WALKS; i++) {
      const walkOf = steps(seeded(seed + 1000 + i), 80);
      const broke = walk(g, walkOf);
      if (!broke) continue;
      assert.equal(broke.rule, expected, `SEED=${seed + 1000 + i}: without ${guard} broke ${broke.rule}`);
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
